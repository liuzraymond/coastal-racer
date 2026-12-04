import RAPIER from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import { Car, type Boost } from '../src/car/car';
import type { CarInput } from '../src/car/carInput';
import { NO_INPUT } from '../src/car/carInput';
import { GRAVITY, PHYSICS_STEP, TRACK_HALF_WIDTH } from '../src/config';
import { GROUP_CAR, GROUP_GHOST, GROUP_TRACK, groups } from '../src/physics/world';
import { Track } from '../src/track/track';
import { COASTAL_CIRCUIT } from '../src/track/trackData';

export const DT = PHYSICS_STEP;
export const NO_BOOST: Boost = { accelMul: 1, topSpeedMul: 1 };
export const realTrack = () => Track.fromControlPoints(COASTAL_CIRCUIT, TRACK_HALF_WIDTH);

/** A large flat floor with one car at the origin heading +z. */
export function flatWorld(track: Track): { world: RAPIER.World; car: Car } {
  const world = new RAPIER.World({ x: 0, y: GRAVITY, z: 0 });
  world.timestep = DT;
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(4000, 0.5, 4000)
      .setTranslation(0, -0.5, 0)
      .setCollisionGroups(groups(GROUP_TRACK, GROUP_CAR | GROUP_GHOST)),
  );
  const car = new Car(world, track, 0);
  car.teleport(new Vector3(0, 0.8, 0), new Quaternion(), 0);
  return { world, car };
}

export function input(partial: Partial<CarInput>): CarInput {
  return { ...NO_INPUT, ...partial };
}

/** Steps the world, calling fn each step for the input. */
export function run(
  world: RAPIER.World, car: Car, seconds: number,
  fn: (t: number) => CarInput, boost: Boost = NO_BOOST, each?: (t: number) => void,
): void {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    car.applyInput(fn(i * DT), boost, DT);
    world.step();
    each?.(i * DT);
  }
}
