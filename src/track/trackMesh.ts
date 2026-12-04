import { Vector3 } from 'three';
import type { Track } from './track';
import { BARRIER_THICKNESS, ROAD_MARGIN, ROAD_SEGMENT_LENGTH } from '../config';

/** Plain arrays so both the renderer and the physics world can use them. */
export interface TriMesh {
  positions: Float32Array;
  indices: Uint32Array;
  uvs?: Float32Array;
}

const ROAD_TEXTURE_REPEAT = 8;

/**
 * Road surface: one cross-section (left, right) every ROAD_SEGMENT_LENGTH metres.
 * The first cross-section is repeated at the end so the texture can wrap cleanly.
 */
export function buildRoad(track: Track): TriMesh {
  const sections = Math.ceil(track.length / ROAD_SEGMENT_LENGTH);
  const half = track.halfWidth + ROAD_MARGIN;
  const positions = new Float32Array((sections + 1) * 6);
  const uvs = new Float32Array((sections + 1) * 4);
  const indices = new Uint32Array(sections * 6);
  const p = new Vector3(), r = new Vector3();
  const repeats = Math.round(track.length / ROAD_TEXTURE_REPEAT);
  for (let i = 0; i <= sections; i++) {
    const s = (i / sections) * track.length;
    track.pointAt(s, p);
    track.rightAt(s, r);
    positions.set([p.x - r.x * half, p.y - r.y * half, p.z - r.z * half], i * 6);
    positions.set([p.x + r.x * half, p.y + r.y * half, p.z + r.z * half], i * 6 + 3);
    const v = (i / sections) * repeats;
    uvs.set([0, v, 1, v], i * 4);
    if (i < sections) {
      const l0 = i * 2, r0 = l0 + 1, l1 = l0 + 2, r1 = l0 + 3;
      indices.set([l0, r0, l1, r0, r1, l1], i * 6);
    }
  }
  return { positions, indices, uvs };
}

/** Visible barriers on both sides: an inner face and a top face. */
export function buildBarriers(track: Track, height: number): TriMesh {
  const sections = Math.ceil(track.length / ROAD_SEGMENT_LENGTH);
  const positions = new Float32Array(sections * 2 * 3 * 3);
  const indices = new Uint32Array(sections * 2 * 12);
  const p = new Vector3(), r = new Vector3(), u = new Vector3();
  let pi = 0, ii = 0;
  for (let i = 0; i < sections; i++) {
    const s = (i / sections) * track.length;
    track.pointAt(s, p);
    track.rightAt(s, r);
    track.upAt(s, u);
    for (const side of [-1, 1]) {
      const inner = side * track.halfWidth;
      const outer = side * (track.halfWidth + BARRIER_THICKNESS);
      const put = (lat: number, h: number) => {
        positions[pi++] = p.x + r.x * lat + u.x * h;
        positions[pi++] = p.y + r.y * lat + u.y * h;
        positions[pi++] = p.z + r.z * lat + u.z * h;
      };
      put(inner, -0.2);
      put(inner, height);
      put(outer, height);
      const sideIndex = side < 0 ? 0 : 1;
      const a = (i * 2 + sideIndex) * 3;
      const b = (((i + 1) % sections) * 2 + sideIndex) * 3;
      // Wind so the inner face looks at the road and the top face looks up.
      const quads = side < 0
        ? [a, a + 1, b, a + 1, b + 1, b, a + 1, a + 2, b + 1, a + 2, b + 2, b + 1]
        : [a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, a + 2, a + 2, b + 1, b + 2];
      indices.set(quads, ii);
      ii += 12;
    }
  }
  return { positions, indices };
}

/**
 * Collision wall for one side of the road: a single smooth strip facing the road.
 * One continuous surface (rather than separate blocks) lets cars slide along it.
 */
export function buildBarrierWall(track: Track, side: -1 | 1, bottom: number, top: number): TriMesh {
  const sections = Math.ceil(track.length / ROAD_SEGMENT_LENGTH);
  const positions = new Float32Array(sections * 6);
  const indices = new Uint32Array(sections * 6);
  const p = new Vector3(), r = new Vector3(), u = new Vector3();
  for (let i = 0; i < sections; i++) {
    const s = (i / sections) * track.length;
    track.pointAt(s, p);
    track.rightAt(s, r);
    track.upAt(s, u);
    const lat = side * track.halfWidth;
    positions.set([p.x + r.x * lat + u.x * bottom, p.y + r.y * lat + u.y * bottom, p.z + r.z * lat + u.z * bottom], i * 6);
    positions.set([p.x + r.x * lat + u.x * top, p.y + r.y * lat + u.y * top, p.z + r.z * lat + u.z * top], i * 6 + 3);
    const a = i * 2, b = ((i + 1) % sections) * 2;
    // Wind so the face normal points at the road.
    indices.set(side < 0 ? [a, b, a + 1, a + 1, b, b + 1] : [a, a + 1, b, a + 1, b + 1, b], i * 6);
  }
  return { positions, indices };
}
