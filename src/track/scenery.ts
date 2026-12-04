import * as THREE from 'three';
import { mulberry32 } from '../ai/botDriver';
import { BARRIER_THICKNESS, COLORS } from '../config';
import type { Track } from './track';
import { tunnelRange } from './trackData';

const CELL = 9;
const MARGIN = 260;
const SEA_FLOOR = -4;

/** Smooth value noise in 2D, 0..1. */
function makeNoise(seed: number): (x: number, z: number) => number {
  const rand = mulberry32(seed);
  const size = 64;
  const grid = new Float32Array(size * size);
  for (let i = 0; i < grid.length; i++) grid[i] = rand();
  const at = (x: number, z: number) => grid[((z % size + size) % size) * size + ((x % size + size) % size)];
  return (x, z) => {
    const xi = Math.floor(x), zi = Math.floor(z);
    const fx = x - xi, fz = z - zi;
    const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
    const a = at(xi, zi) + (at(xi + 1, zi) - at(xi, zi)) * sx;
    const b = at(xi, zi + 1) + (at(xi + 1, zi + 1) - at(xi, zi + 1)) * sx;
    return a + (b - a) * sz;
  };
}

const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

interface Ground { height: number; edge: number; inside: boolean; trackY: number }

/**
 * Everything that is looked at but never touched: the island the road runs over,
 * the tunnel, trees, rocks, the start gantry and the sky. No colliders.
 */
export function buildScenery(track: Track): THREE.Group {
  const group = new THREE.Group();
  const noise = makeNoise(7);
  const rand = mulberry32(99);

  // Coarse copy of the centre line for nearest-point searches.
  const step = 6;
  const count = Math.floor(track.length / step);
  const cx = new Float32Array(count), cy = new Float32Array(count), cz = new Float32Array(count);
  const p = new THREE.Vector3();
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < count; i++) {
    track.pointAt(i * step, p);
    cx[i] = p.x; cy[i] = p.y; cz[i] = p.z;
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
  }
  const [tunnelStart, tunnelEnd] = tunnelRange(track);

  /** Terrain height at a point, from how far it is from the road and on which side. */
  const ground = (x: number, z: number): Ground => {
    let best = 0, bestD = Infinity;
    for (let i = 0; i < count; i++) {
      const d = (x - cx[i]) ** 2 + (z - cz[i]) ** 2;
      if (d < bestD) { bestD = d; best = i; }
    }
    const proj = track.project(p.set(x, cy[best], z), best * step);
    const trackY = track.pointAt(proj.s).y;
    const edge = Math.abs(proj.lateral) - track.halfWidth - BARRIER_THICKNESS;
    const inside = proj.lateral > 0; // the lap runs clockwise, so the right-hand side is the middle of the island
    const n = noise(x / 70, z / 70) * 0.65 + noise(x / 23, z / 23) * 0.35;
    let height: number;
    if (inside) {
      const rise = smooth(2, 55, edge) * (3 + n * 13);
      height = trackY - 0.9 + smooth(0, 6, edge) * 0.6 + rise;
    } else {
      const fall = smooth(3, 75 + n * 40, edge);
      height = (trackY - 0.9) * (1 - fall) + SEA_FLOOR * fall + (1 - fall) * n * 2.5 * smooth(4, 30, edge);
    }
    // The grid is coarse, so keep it clearly below the road wherever a cell could reach the tarmac.
    if (edge < CELL * 1.5) height = Math.min(height, trackY - 1.2);
    return { height, edge, inside, trackY };
  };

  // --- terrain grid ---
  const nx = Math.ceil((maxX - minX + 2 * MARGIN) / CELL), nz = Math.ceil((maxZ - minZ + 2 * MARGIN) / CELL);
  const terrain = new THREE.PlaneGeometry(nx * CELL, nz * CELL, nx, nz);
  terrain.rotateX(-Math.PI / 2);
  terrain.translate((minX + maxX) / 2, 0, (minZ + maxZ) / 2);
  const pos = terrain.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const sand = new THREE.Color(COLORS.sand), grass = new THREE.Color(COLORS.grass);
  const rock = new THREE.Color(COLORS.cliff), dry = new THREE.Color(0x9aa066);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const g = ground(x, z);
    pos.setY(i, g.height);
    const n = noise(x / 31 + 40, z / 31 + 40);
    if (g.height < 2.2) c.copy(sand);
    else if (g.height - g.trackY > 9) c.copy(rock).lerp(grass, n * 0.5);
    else c.copy(grass).lerp(dry, n);
    if (g.height < 4 && g.height >= 2.2) c.lerp(sand, 1 - (g.height - 2.2) / 1.8);
    c.multiplyScalar(0.9 + n * 0.2);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  terrain.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrain.computeVertexNormals();
  group.add(new THREE.Mesh(terrain, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })));

  // --- verge: fills the gap between the barrier and the coarse terrain ---
  {
    const sections = Math.ceil(track.length / 4);
    const positions: number[] = [], index: number[] = [];
    const r = new THREE.Vector3(), u = new THREE.Vector3();
    for (let i = 0; i < sections; i++) {
      const s = (i / sections) * track.length;
      track.pointAt(s, p); track.rightAt(s, r); track.upAt(s, u);
      for (const side of [-1, 1]) {
        const a = side * (track.halfWidth + BARRIER_THICKNESS), b = side * (track.halfWidth + 9);
        positions.push(p.x + r.x * a, p.y + r.y * a + 0.02, p.z + r.z * a);
        positions.push(p.x + r.x * b, p.y + r.y * b - 1.6, p.z + r.z * b);
      }
      const k = i * 4, m = ((i + 1) % sections) * 4;
      index.push(k, m, k + 1, k + 1, m, m + 1, k + 2, k + 3, m + 2, k + 3, m + 3, m + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(index);
    geo.computeVertexNormals();
    group.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0x8c8a6a, side: THREE.DoubleSide })));
  }

  // --- tunnel: a lined arch inside a rocky headland ---
  {
    const ring = 10, sections = Math.ceil((tunnelEnd - tunnelStart) / 4);
    const r = new THREE.Vector3(), u = new THREE.Vector3();
    const halfW = track.halfWidth + 0.6, top = 6.5;
    const outerW = track.halfWidth + 13, outerTop = 15;
    const inner: number[] = [], outer: number[] = [], innerIndex: number[] = [], outerIndex: number[] = [];
    for (let i = 0; i <= sections; i++) {
      const s = tunnelStart + (i / sections) * (tunnelEnd - tunnelStart);
      track.pointAt(s, p); track.rightAt(s, r); track.upAt(s, u);
      // The headland is lower at its two ends so the portals look cut into a slope.
      const endFade = 0.72 + 0.28 * Math.sin(Math.PI * (i / sections));
      for (let k = 0; k <= ring; k++) {
        const a = Math.PI * (k / ring);
        const lat = -Math.cos(a) * halfW, h = Math.sin(a) * top + (k === 0 || k === ring ? -0.3 : 0.9);
        inner.push(p.x + r.x * lat + u.x * h, p.y + r.y * lat + u.y * h, p.z + r.z * lat + u.z * h);
        const jitter = 0.85 + rand() * 0.3;
        const olat = -Math.cos(a) * outerW * (k === 0 || k === ring ? 1.25 : jitter);
        const oh = Math.sin(a) * outerTop * endFade * jitter - 3;
        outer.push(p.x + r.x * olat, p.y + oh, p.z + r.z * olat);
      }
      if (i < sections) {
        for (let k = 0; k < ring; k++) {
          const a = i * (ring + 1) + k, b = a + ring + 1;
          innerIndex.push(a, b, a + 1, a + 1, b, b + 1);
          outerIndex.push(a, a + 1, b, a + 1, b + 1, b);
        }
      }
    }
    // Portal faces join the lining to the rock at each end.
    const rockPositions = outer.slice();
    const base = rockPositions.length / 3;
    for (const end of [0, sections]) {
      for (let k = 0; k <= ring; k++) {
        const io = (end * (ring + 1) + k) * 3;
        rockPositions.push(inner[io], inner[io + 1], inner[io + 2], outer[io], outer[io + 1], outer[io + 2]);
      }
    }
    for (let e = 0; e < 2; e++) {
      for (let k = 0; k < ring; k++) {
        const a = base + e * (ring + 1) * 2 + k * 2;
        outerIndex.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const liningGeo = new THREE.BufferGeometry();
    liningGeo.setAttribute('position', new THREE.Float32BufferAttribute(inner, 3));
    liningGeo.setIndex(innerIndex);
    liningGeo.computeVertexNormals();
    group.add(new THREE.Mesh(liningGeo, new THREE.MeshLambertMaterial({ color: 0x6f6a62, side: THREE.DoubleSide })));
    const rockGeo = new THREE.BufferGeometry();
    rockGeo.setAttribute('position', new THREE.Float32BufferAttribute(rockPositions, 3));
    rockGeo.setIndex(outerIndex);
    rockGeo.computeVertexNormals();
    group.add(new THREE.Mesh(rockGeo, new THREE.MeshLambertMaterial({ color: COLORS.cliff, side: THREE.DoubleSide, flatShading: true })));

    // Lamps along the roof so the tunnel reads as lit.
    const lampGeo = new THREE.BoxGeometry(1.6, 0.12, 0.5);
    const lamps = new THREE.InstancedMesh(lampGeo, new THREE.MeshBasicMaterial({ color: 0xffe9b8 }), sections);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), t = new THREE.Vector3();
    for (let i = 0; i < sections; i++) {
      const s = tunnelStart + ((i + 0.5) / sections) * (tunnelEnd - tunnelStart);
      track.pointAt(s, p); track.upAt(s, u); track.tangentAt(s, t); track.rightAt(s, r);
      q.setFromRotationMatrix(m.makeBasis(r, u, t.clone().negate()));
      m.compose(p.clone().addScaledVector(u, top + 0.7), q, new THREE.Vector3(1, 1, 1));
      lamps.setMatrixAt(i, m);
    }
    group.add(lamps);
  }

  // --- palms and rocks, scattered beside the road ---
  {
    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.28, 1, 5);
    trunkGeo.translate(0, 0.5, 0);
    const crownGeo = new THREE.ConeGeometry(1, 0.5, 6);
    crownGeo.translate(0, 0.1, 0);
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const maxPalms = 420, maxRocks = 260;
    const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: COLORS.palmTrunk }), maxPalms);
    const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshLambertMaterial({ color: COLORS.palmLeaf, flatShading: true }), maxPalms);
    const rocks = new THREE.InstancedMesh(rockGeo, new THREE.MeshLambertMaterial({ color: COLORS.rock, flatShading: true }), maxRocks);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), at = new THREE.Vector3();
    const r = new THREE.Vector3();
    let palms = 0, rockCount = 0;
    for (let tries = 0; tries < 2600 && (palms < maxPalms || rockCount < maxRocks); tries++) {
      const s = rand() * track.length;
      if (s > tunnelStart - 25 && s < tunnelEnd + 25) continue;
      const side = rand() < 0.5 ? -1 : 1;
      const dist = track.halfWidth + 3 + rand() * rand() * 55;
      track.pointAt(s, p); track.rightAt(s, r);
      const x = p.x + r.x * side * dist, z = p.z + r.z * side * dist;
      const g = ground(x, z);
      if (g.edge < 2.5 || g.height < 1.2) continue; // too close to the road (possibly another part of it) or in the sea
      at.set(x, g.height - 0.15, z);
      if (rand() < 0.62 && palms < maxPalms && g.height > 2.4) {
        const h = 5 + rand() * 5;
        e.set((rand() - 0.5) * 0.25, rand() * 6.28, (rand() - 0.5) * 0.25);
        q.setFromEuler(e);
        m.compose(at, q, sc.set(1, h, 1));
        trunks.setMatrixAt(palms, m);
        const topPoint = new THREE.Vector3(0, h, 0).applyQuaternion(q).add(at);
        const w = 2.2 + rand() * 1.4;
        m.compose(topPoint, q, sc.set(w, 2.2 + rand(), w));
        crowns.setMatrixAt(palms, m);
        palms++;
      } else if (rockCount < maxRocks) {
        const w = 0.6 + rand() * rand() * 3.2;
        e.set(rand() * 3, rand() * 6, rand() * 3);
        m.compose(at, q.setFromEuler(e), sc.set(w, w * (0.5 + rand() * 0.5), w * (0.7 + rand() * 0.6)));
        rocks.setMatrixAt(rockCount++, m);
      }
    }
    trunks.count = crowns.count = palms;
    rocks.count = rockCount;
    group.add(trunks, crowns, rocks);
  }

  // --- start line and gantry ---
  {
    const r = track.rightAt(0), u = track.upAt(0), t = track.tangentAt(0);
    const basis = new THREE.Matrix4().makeBasis(r, u, t.clone().negate());
    const q = new THREE.Quaternion().setFromRotationMatrix(basis);
    const origin = track.pointAt(0);

    const canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = 32;
    const g = canvas.getContext('2d')!;
    for (let i = 0; i < 32; i++) for (let j = 0; j < 4; j++) {
      g.fillStyle = (i + j) % 2 ? '#1b1d20' : '#eceae0';
      g.fillRect(i * 8, j * 8, 8, 8);
    }
    const checks = new THREE.CanvasTexture(canvas);
    checks.colorSpace = THREE.SRGBColorSpace;
    checks.magFilter = THREE.NearestFilter;
    const line = new THREE.Mesh(
      new THREE.PlaneGeometry(track.halfWidth * 2, 1.6),
      new THREE.MeshBasicMaterial({ map: checks, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    );
    line.quaternion.copy(q).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2));
    line.position.copy(origin).addScaledVector(u, 0.03);
    group.add(line);

    const steel = new THREE.MeshLambertMaterial({ color: 0x4a4f55 });
    const gantry = new THREE.Group();
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.5, 8, 0.5), steel);
      post.position.set(side * (track.halfWidth + 1.2), 4, 0);
      gantry.add(post);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(track.halfWidth * 2 + 3.4, 0.6, 0.6), steel);
    beam.position.y = 7.9;
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(track.halfWidth * 2, 1.2), new THREE.MeshBasicMaterial({ map: checks, side: THREE.DoubleSide }));
    banner.position.set(0, 7.0, 0);
    gantry.add(beam, banner);
    gantry.quaternion.copy(q);
    gantry.position.copy(origin);
    group.add(gantry);
  }

  // --- sky dome and far islands ---
  {
    const sky = new THREE.SphereGeometry(2300, 24, 12);
    const sp = sky.attributes.position;
    const skyColors = new Float32Array(sp.count * 3);
    const top = new THREE.Color(0x5f93bf), horizon = new THREE.Color(COLORS.horizon);
    for (let i = 0; i < sp.count; i++) {
      const h = Math.max(0, sp.getY(i) / 2300);
      c.copy(horizon).lerp(top, Math.pow(h, 0.55));
      skyColors.set([c.r, c.g, c.b], i * 3);
    }
    sky.setAttribute('color', new THREE.BufferAttribute(skyColors, 3));
    const dome = new THREE.Mesh(sky, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    dome.position.set((minX + maxX) / 2, 0, (minZ + maxZ) / 2);
    dome.renderOrder = -1;
    group.add(dome);

    const far = new THREE.MeshLambertMaterial({ color: 0x7f8f86, flatShading: true });
    const islandGeo = new THREE.ConeGeometry(1, 1, 7);
    const islands = new THREE.InstancedMesh(islandGeo, far, 7);
    const m = new THREE.Matrix4(), sc = new THREE.Vector3(), at = new THREE.Vector3(), q = new THREE.Quaternion();
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + rand();
      const d = 1300 + rand() * 500;
      const h = 60 + rand() * 140;
      at.set((minX + maxX) / 2 + Math.cos(a) * d, h / 2 - 4, (minZ + maxZ) / 2 + Math.sin(a) * d);
      m.compose(at, q, sc.set(180 + rand() * 260, h, 140 + rand() * 220));
      islands.setMatrixAt(i, m);
    }
    group.add(islands);
  }

  return group;
}
