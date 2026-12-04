import * as THREE from 'three';
import type { Track } from '../track/track';
import { buildBarriers, buildRoad, type TriMesh } from '../track/trackMesh';
import { buildCarMesh, type CarMesh } from '../car/carMesh';
import type { Car } from '../car/car';
import { buildScenery } from '../track/scenery';
import { BARRIER_HEIGHT, COLORS, ROAD_MARGIN, SUSPENSION_REST, WHEEL_MOUNT_Y, WHEEL_RADIUS } from '../config';

function toGeometry(mesh: TriMesh): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
  if (mesh.uvs) geo.setAttribute('uv', new THREE.BufferAttribute(mesh.uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
  geo.computeVertexNormals();
  return geo;
}

/** Asphalt with edge lines and a dashed centre line, drawn once to a canvas. */
function roadTexture(track: Track): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  g.fillStyle = COLORS.asphalt;
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < 2600; i++) {
    const v = 50 + Math.random() * 30;
    g.fillStyle = `rgba(${v},${v},${v + 3},0.35)`;
    g.fillRect(Math.random() * size, Math.random() * size, 1.5, 1.5);
  }
  const total = 2 * (track.halfWidth + ROAD_MARGIN);
  const u = (lateral: number) => ((lateral + total / 2) / total) * size;
  g.fillStyle = COLORS.roadLine;
  const lineWidth = (0.18 / total) * size;
  g.fillRect(u(-track.halfWidth + 0.5), 0, lineWidth, size);
  g.fillRect(u(track.halfWidth - 0.5) - lineWidth, 0, lineWidth, size);
  g.fillRect(u(0) - lineWidth / 2, 0, lineWidth, size * 0.45);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Draws one car from physics state, interpolating between the last two steps. */
export class CarView {
  readonly mesh: CarMesh;
  readonly position = new THREE.Vector3();
  readonly quaternion = new THREE.Quaternion();
  private readonly prevPos = new THREE.Vector3();
  private readonly prevQuat = new THREE.Quaternion();
  private readonly curPos = new THREE.Vector3();
  private readonly curQuat = new THREE.Quaternion();
  private spin = 0;
  private fresh = true;

  constructor(color: number) {
    this.mesh = buildCarMesh(color);
  }

  /** Call after every physics step. */
  capture(car: Car, dt: number): void {
    this.prevPos.copy(this.curPos);
    this.prevQuat.copy(this.curQuat);
    this.curPos.copy(car.position);
    this.curQuat.copy(car.quaternion);
    if (this.fresh || this.prevPos.distanceToSquared(this.curPos) > 25) {
      // First frame or a teleport: do not smear between the two places.
      this.prevPos.copy(this.curPos);
      this.prevQuat.copy(this.curQuat);
      this.fresh = false;
    }
    this.spin += (car.speed / WHEEL_RADIUS) * dt;
    const steer = car.steering;
    this.mesh.wheels.forEach((wheel, i) => {
      wheel.position.y = WHEEL_MOUNT_Y - Math.min(car.suspensionLength(i), SUSPENSION_REST + 0.1);
      wheel.rotation.set(this.spin, i < 2 ? -steer : 0, 0, 'YXZ');
    });
  }

  /** Brake lights and the nitro flame. intensity is 0 (off) to 1 (shockwave). */
  setEffects(braking: boolean, nitroIntensity: number, ghost: boolean): void {
    this.mesh.brakeLights.color.setHex(braking ? 0xff3b2a : 0x6a1410);
    const flame = this.mesh.flame;
    flame.visible = nitroIntensity > 0;
    if (flame.visible) {
      const flicker = 0.85 + Math.random() * 0.3;
      flame.scale.set(1 + nitroIntensity * 0.6, (0.6 + nitroIntensity) * flicker, 1 + nitroIntensity * 0.6);
      (flame.material as THREE.MeshBasicMaterial).color.setHex(
        nitroIntensity >= 1 ? 0xc9a2ff : nitroIntensity > 0.5 ? 0xffd166 : 0x8fd0ff,
      );
    }
    // A respawned car blinks until it can be hit again.
    this.mesh.group.visible = !ghost || Math.floor(performance.now() / 90) % 2 === 0;
  }

  apply(alpha: number): void {
    this.position.lerpVectors(this.prevPos, this.curPos, alpha);
    this.quaternion.slerpQuaternions(this.prevQuat, this.curQuat, alpha);
    this.mesh.group.position.copy(this.position);
    this.mesh.group.quaternion.copy(this.quaternion);
  }
}

export class GameScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.3, 2500);
  readonly cars: CarView[] = [];

  constructor(private readonly canvas: HTMLCanvasElement, track: Track) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.scene.background = new THREE.Color(COLORS.sky);
    this.scene.fog = new THREE.Fog(COLORS.horizon, 300, 2100);

    this.scene.add(new THREE.HemisphereLight(0xdfeaf2, 0x8a8068, 1.25));
    const sun = new THREE.DirectionalLight(0xfff2dc, 1.9);
    sun.position.set(-0.5, 1, 0.35);
    this.scene.add(sun);

    const road = new THREE.Mesh(toGeometry(buildRoad(track)), new THREE.MeshLambertMaterial({ map: roadTexture(track) }));
    this.scene.add(road);
    const barriers = new THREE.Mesh(
      toGeometry(buildBarriers(track, BARRIER_HEIGHT)),
      new THREE.MeshLambertMaterial({ color: COLORS.barrier, side: THREE.DoubleSide }),
    );
    this.scene.add(barriers);

    const sea = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.MeshLambertMaterial({ color: COLORS.sea }));
    sea.rotation.x = -Math.PI / 2;
    this.scene.add(sea);
    this.scene.add(buildScenery(track));

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  addCar(color: number): CarView {
    const view = new CarView(color);
    this.cars.push(view);
    this.scene.add(view.mesh.group);
    return view;
  }

  clearCars(): void {
    for (const view of this.cars) {
      this.scene.remove(view.mesh.group);
      // Geometry is built per car; the paint and light materials are too. Shared materials are left alone.
      view.mesh.group.traverse((node) => { if (node instanceof THREE.Mesh) node.geometry.dispose(); });
      for (const material of view.mesh.ownMaterials) material.dispose();
    }
    this.cars.length = 0;
  }

  resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  render(alpha: number): void {
    for (const car of this.cars) car.apply(alpha);
    this.renderer.render(this.scene, this.camera);
  }
}
