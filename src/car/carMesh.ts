import * as THREE from 'three';
import { CAR_HALF_EXTENTS, WHEEL_AXLE_Z, WHEEL_HALF_TRACK, WHEEL_MOUNT_Y, WHEEL_RADIUS } from '../config';

export interface CarMesh {
  group: THREE.Group;
  /** 0 front left, 1 front right, 2 rear left, 3 rear right. */
  wheels: THREE.Group[];
  brakeLights: THREE.MeshBasicMaterial;
  flame: THREE.Mesh;
  /** Materials created for this car alone, to be disposed with it. */
  ownMaterials: THREE.Material[];
}

const glass = new THREE.MeshLambertMaterial({ color: 0x1c2228 });
const dark = new THREE.MeshLambertMaterial({ color: 0x18191b });
const rim = new THREE.MeshLambertMaterial({ color: 0x9a9da0 });
const headlight = new THREE.MeshBasicMaterial({ color: 0xf4f1e4 });

let shadowMap: THREE.CanvasTexture | null = null;
function shadowTexture(): THREE.CanvasTexture {
  if (shadowMap) return shadowMap;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 6, 32, 32, 32);
  grad.addColorStop(0, 'rgba(0,0,0,0.5)');
  grad.addColorStop(0.7, 'rgba(0,0,0,0.32)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  shadowMap = new THREE.CanvasTexture(canvas);
  return shadowMap;
}

/** Tapers the top face of a box toward its centre to make a cabin or nose shape. */
function taper(geo: THREE.BoxGeometry, sx: number, frontZ: number, backZ: number): THREE.BoxGeometry {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) > 0) {
      pos.setX(i, pos.getX(i) * sx);
      pos.setZ(i, pos.getZ(i) > 0 ? pos.getZ(i) - frontZ : pos.getZ(i) + backZ);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

/** Low-poly car. Local axes match the physics chassis: +z forward, +y up, +x left. */
export function buildCarMesh(color: number): CarMesh {
  const h = CAR_HALF_EXTENTS;
  const paint = new THREE.MeshLambertMaterial({ color });
  const group = new THREE.Group();

  const body = new THREE.Mesh(taper(new THREE.BoxGeometry(h.x * 2, 0.5, h.z * 2), 0.94, 0.25, 0.1), paint);
  body.position.y = 0;
  group.add(body);

  const cabin = new THREE.Mesh(taper(new THREE.BoxGeometry(h.x * 1.7, 0.42, 2.2), 0.8, 0.75, 0.45), glass);
  cabin.position.set(0, 0.45, -0.25);
  group.add(cabin);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(h.x * 1.34, 0.04, 1.0), paint);
  roof.position.set(0, 0.67, -0.4);
  group.add(roof);

  const spoiler = new THREE.Mesh(new THREE.BoxGeometry(h.x * 1.9, 0.05, 0.35), dark);
  spoiler.position.set(0, 0.48, -h.z + 0.25);
  group.add(spoiler);
  for (const x of [-0.6, 0.6]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.22, 0.2), dark);
    post.position.set(x, 0.36, -h.z + 0.25);
    group.add(post);
  }

  const skirt = new THREE.Mesh(new THREE.BoxGeometry(h.x * 2.02, 0.12, h.z * 2.02), dark);
  skirt.position.y = -0.24;
  group.add(skirt);

  for (const x of [-0.62, 0.62]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.05), headlight);
    lamp.position.set(x, 0.08, h.z - 0.02);
    group.add(lamp);
  }
  const brakeLights = new THREE.MeshBasicMaterial({ color: 0x6a1410 });
  const tail = new THREE.Mesh(new THREE.BoxGeometry(h.x * 1.7, 0.09, 0.05), brakeLights);
  tail.position.set(0, 0.12, -h.z + 0.01);
  group.add(tail);

  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.22, 1.6, 6),
    new THREE.MeshBasicMaterial({ color: 0x8fd0ff, transparent: true, opacity: 0.85 }),
  );
  flame.rotation.x = -Math.PI / 2;
  flame.position.set(0, -0.05, -h.z - 0.8);
  flame.visible = false;
  group.add(flame);

  // A soft dark patch under the car stands in for a shadow.
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(h.x * 2 + 0.7, h.z * 2 + 0.7),
    new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = -0.6;
  group.add(shadow);

  const wheels: THREE.Group[] = [];
  const tyreGeo = new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.26, 12);
  tyreGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(WHEEL_RADIUS * 0.55, WHEEL_RADIUS * 0.55, 0.27, 8);
  rimGeo.rotateZ(Math.PI / 2);
  for (const [x, z] of [
    [WHEEL_HALF_TRACK, WHEEL_AXLE_Z], [-WHEEL_HALF_TRACK, WHEEL_AXLE_Z],
    [WHEEL_HALF_TRACK, -WHEEL_AXLE_Z], [-WHEEL_HALF_TRACK, -WHEEL_AXLE_Z],
  ]) {
    const wheel = new THREE.Group();
    wheel.add(new THREE.Mesh(tyreGeo, dark), new THREE.Mesh(rimGeo, rim));
    wheel.position.set(x, WHEEL_MOUNT_Y - 0.3, z);
    group.add(wheel);
    wheels.push(wheel);
  }
  return { group, wheels, brakeLights, flame, ownMaterials: [paint, brakeLights, flame.material as THREE.Material, shadow.material as THREE.Material] };
}
