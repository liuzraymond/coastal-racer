import RAPIER from '@dimforge/rapier3d-compat';
import { Matrix4, Quaternion, Vector3 } from 'three';
import type { Track } from '../track/track';
import { buildBarrierWall, buildRoad } from '../track/trackMesh';
import {
  BARRIER_COLLIDER_HEIGHT, BARRIER_COLLIDER_SECTION, BARRIER_FRICTION, BARRIER_RESTITUTION,
  GRAVITY, PHYSICS_STEP,
} from '../config';

export const GROUP_TRACK = 0x0001;
export const GROUP_CAR = 0x0002;
export const GROUP_GHOST = 0x0004;

/** Rapier interaction groups: membership in the high 16 bits, filter in the low 16. */
export function groups(membership: number, filter: number): number {
  return ((membership << 16) | filter) >>> 0;
}

export interface PhysicsWorld {
  world: RAPIER.World;
  /** Fixed body holding the road surface. */
  roadBody: RAPIER.RigidBody;
  /** Fixed body holding every barrier section. */
  barrierBody: RAPIER.RigidBody;
}

let ready: Promise<void> | null = null;

/** Loads the Rapier WebAssembly module once. */
export function initPhysics(): Promise<void> {
  ready ??= RAPIER.init();
  return ready;
}

const BARRIER_HALF_THICKNESS = 0.5;
const BARRIER_BACKSTOP_GAP = 0.9;

export function createWorld(track: Track): PhysicsWorld {
  const world = new RAPIER.World({ x: 0, y: GRAVITY, z: 0 });
  world.timestep = PHYSICS_STEP;
  const trackGroups = groups(GROUP_TRACK, GROUP_CAR | GROUP_GHOST);

  const roadBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  const road = buildRoad(track);
  world.createCollider(
    RAPIER.ColliderDesc.trimesh(road.positions, road.indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES)
      .setFriction(1)
      .setCollisionGroups(trackGroups),
    roadBody,
  );

  const barrierBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  for (const side of [-1, 1] as const) {
    const wall = buildBarrierWall(track, side, -1, BARRIER_COLLIDER_HEIGHT - 1);
    world.createCollider(
      RAPIER.ColliderDesc.trimesh(wall.positions, wall.indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES)
        .setFriction(BARRIER_FRICTION)
        .setRestitution(BARRIER_RESTITUTION)
        .setCollisionGroups(trackGroups),
      barrierBody,
    );
  }

  // Backstop: solid blocks a little behind the walls, in case anything gets through.
  const sections = Math.ceil(track.length / BARRIER_COLLIDER_SECTION);
  const sectionLength = track.length / sections;
  const p = new Vector3(), r = new Vector3(), u = new Vector3(), t = new Vector3();
  const basis = new Matrix4(), q = new Quaternion(), c = new Vector3();
  for (let i = 0; i < sections; i++) {
    const s = (i + 0.5) * sectionLength;
    track.pointAt(s, p);
    track.rightAt(s, r);
    track.upAt(s, u);
    t.crossVectors(r, u); // points backward along the track; completes a right-handed basis
    q.setFromRotationMatrix(basis.makeBasis(r, u, t));
    for (const side of [-1, 1]) {
      c.copy(p)
        .addScaledVector(r, side * (track.halfWidth + BARRIER_BACKSTOP_GAP + BARRIER_HALF_THICKNESS))
        .addScaledVector(u, BARRIER_COLLIDER_HEIGHT / 2 - 1);
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(BARRIER_HALF_THICKNESS, BARRIER_COLLIDER_HEIGHT / 2, sectionLength * 0.6)
          .setTranslation(c.x, c.y, c.z)
          .setRotation(q)
          .setFriction(BARRIER_FRICTION)
          .setRestitution(BARRIER_RESTITUTION)
          .setCollisionGroups(trackGroups),
        barrierBody,
      );
    }
  }
  return { world, roadBody, barrierBody };
}
