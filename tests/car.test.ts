import { beforeAll, describe, expect, test } from 'vitest';
import { Vector3 } from 'three';
import { createWorld, initPhysics } from '../src/physics/world';
import { Car } from '../src/car/car';
import { CAR_TOP_SPEED } from '../src/config';
import { DT, flatWorld, input, realTrack, run } from './helpers';

const track = realTrack();
beforeAll(() => initPhysics());

const up = (car: Car) => new Vector3(0, 1, 0).applyQuaternion(car.quaternion).y;

describe('car on a flat plane', () => {
  test('settles on its wheels and stays put with no input', () => {
    const { world, car } = flatWorld(track);
    run(world, car, 3, () => input({}));
    expect(Math.abs(car.speed)).toBeLessThan(0.2);
    expect(car.isAirborne).toBe(false);
    expect(up(car)).toBeGreaterThan(0.99);
    expect(car.position.y).toBeGreaterThan(0.3);
    expect(car.position.y).toBeLessThan(0.9);
  });

  test('0 to 100 km/h takes 2.5 to 3.5 s', () => {
    const { world, car } = flatWorld(track);
    run(world, car, 1, () => input({}));
    let reached = -1;
    run(world, car, 6, () => input({ throttle: 1 }), undefined, (t) => {
      if (reached < 0 && car.speed >= 27.8) reached = t;
    });
    expect(reached).toBeGreaterThan(2.5);
    expect(reached).toBeLessThan(3.5);
  });

  test('top speed is 66 to 70 m/s and is never exceeded', () => {
    const { world, car } = flatWorld(track);
    let max = 0;
    run(world, car, 20, () => input({ throttle: 1 }), undefined, () => { max = Math.max(max, car.speed); });
    expect(car.speed).toBeGreaterThan(66);
    expect(max).toBeLessThanOrEqual(70);
    expect(CAR_TOP_SPEED).toBeCloseTo(69.4, 1);
  });

  test('tracks straight and upright at top speed', () => {
    const { world, car } = flatWorld(track);
    run(world, car, 14, () => input({ throttle: 1 }));
    const x0 = car.position.x;
    run(world, car, 10, () => input({ throttle: 1 }));
    expect(Math.abs(car.position.x - x0)).toBeLessThan(1);
    expect(up(car)).toBeGreaterThan(0.99);
  });

  test('steering right turns the car to its right', () => {
    const { world, car } = flatWorld(track);
    run(world, car, 3, () => input({ throttle: 1 }));
    run(world, car, 1.5, () => input({ throttle: 1, steer: 1 }));
    // Heading +z with y up, the car's right is -x.
    expect(car.position.x).toBeLessThan(-1);
    expect(up(car)).toBeGreaterThan(0.97);
  });

  test('full steer without drift grips; with drift it slides; releasing recovers', () => {
    const { world, car } = flatWorld(track);
    run(world, car, 3.4, () => input({ throttle: 1 }));
    expect(car.speed).toBeGreaterThan(28);
    let maxSlip = 0;
    run(world, car, 2, () => input({ throttle: 1, steer: 1 }), undefined, () => {
      maxSlip = Math.max(maxSlip, Math.abs(car.slipAngle));
    });
    expect(maxSlip).toBeLessThan(0.15);
    expect(car.isDrifting).toBe(false);

    run(world, car, 1, () => input({ throttle: 1, steer: 1, drift: true }));
    expect(Math.abs(car.slipAngle)).toBeGreaterThan(0.3);
    expect(car.isDrifting).toBe(true);
    expect(up(car)).toBeGreaterThan(0.95);

    // A held drift stays controlled rather than spinning out.
    run(world, car, 3, () => input({ throttle: 1, steer: 1, drift: true }));
    expect(Math.abs(car.slipAngle)).toBeLessThan(1.0);
    expect(car.speed).toBeGreaterThan(15);

    run(world, car, 1, () => input({ throttle: 1 }));
    expect(Math.abs(car.slipAngle)).toBeLessThan(0.1);
    expect(car.isDrifting).toBe(false);
  });

  test('boost raises top speed to 80 to 84 m/s', () => {
    const { world, car } = flatWorld(track);
    run(world, car, 25, () => input({ throttle: 1 }), { accelMul: 1, topSpeedMul: 1.2 });
    expect(car.speed).toBeGreaterThan(80);
    expect(car.speed).toBeLessThan(84);
  });

  test('brake stops the car, then reverses slowly', () => {
    const { world, car } = flatWorld(track);
    run(world, car, 4, () => input({ throttle: 1 }));
    const v = car.speed;
    run(world, car, 1, () => input({ brake: 1 }));
    expect(car.speed).toBeLessThan(v - 15);
    run(world, car, 6, () => input({ brake: 1 }));
    expect(car.speed).toBeLessThan(-2);
    expect(car.speed).toBeGreaterThan(-12);
  });

  test('enginePowerMul scales acceleration', () => {
    const a = flatWorld(track), b = flatWorld(track);
    b.car.enginePowerMul = 1.05;
    run(a.world, a.car, 3, () => input({ throttle: 1 }));
    run(b.world, b.car, 3, () => input({ throttle: 1 }));
    expect(b.car.speed).toBeGreaterThan(a.car.speed * 1.02);
  });
});

describe('car on the circuit', () => {
  test('placeAt puts the car on the road facing along the track', () => {
    const { world } = createWorld(track);
    const car = new Car(world, track, 0);
    car.placeAt(100, 2, 0);
    run(world, car, 2, () => input({}));
    const proj = track.project(car.position, 100);
    expect(Math.abs(track.delta(100, proj.s))).toBeLessThan(1);
    expect(proj.lateral).toBeGreaterThan(1.5);
    expect(proj.lateral).toBeLessThan(2.5);
    const forward = new Vector3(0, 0, 1).applyQuaternion(car.quaternion);
    expect(forward.dot(track.tangentAt(100))).toBeGreaterThan(0.99);
    expect(car.isAirborne).toBe(false);
  });

  test('takes the crest at 66 m/s and is upright on the road afterwards', () => {
    const { world } = createWorld(track);
    const car = new Car(world, track, 0);
    // Find the crest: the most convex point of the lap.
    let crest = 0, sharpest = 0;
    for (let s = 0; s < track.length; s++) {
      const bend = track.tangentAt(s).y - track.tangentAt(s + 1).y;
      if (bend > sharpest) { sharpest = bend; crest = s; }
    }
    car.placeAt(crest - 120, 0, 66);
    let hint = crest - 120, airborne = false;
    const steps = Math.round(3 / DT);
    for (let i = 0; i < steps; i++) {
      const proj = track.project(car.position, hint);
      hint = proj.s;
      // Hold the centre line with a simple steer toward it.
      const forward = new Vector3(0, 0, 1).applyQuaternion(car.quaternion);
      const headingError = forward.dot(track.rightAt(proj.s + 15));
      const steer = Math.max(-1, Math.min(1, -proj.lateral * 0.08 - headingError * 2));
      const throttle = car.speed < 66 ? 1 : 0;
      car.applyInput(input({ throttle, steer }), { accelMul: 1, topSpeedMul: 1 }, DT);
      world.step();
      if (car.isAirborne) airborne = true;
    }
    expect(airborne).toBe(true);
    expect(up(car)).toBeGreaterThan(0.9);
    expect(car.isAirborne).toBe(false);
    const end = track.project(car.position, hint);
    expect(Math.abs(end.lateral)).toBeLessThan(track.halfWidth);
    expect(track.delta(crest, end.s)).toBeGreaterThan(60);
  });
});
