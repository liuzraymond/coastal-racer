import { beforeAll, describe, expect, test } from 'vitest';
import { Car } from '../src/car/car';
import * as C from '../src/config';
import { createWorld, initPhysics } from '../src/physics/world';
import { WreckManager } from '../src/race/wreck';
import { realTrack } from './helpers';

const DT = 1 / 60;
const track = realTrack();
beforeAll(() => initPhysics());

function setup(positions: number[]) {
  const { world } = createWorld(track);
  const cars = positions.map((s, id) => { const c = new Car(world, track, id); c.placeAt(s, 0, 0); return c; });
  const wrecks = new WreckManager(track, cars);
  const carS = [...positions];
  const tick = (seconds: number, moving = true) => {
    const out: { carId: number; byCarId: number | null }[] = [];
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      // Pretend every car is making progress unless told otherwise.
      if (moving) for (let k = 0; k < carS.length; k++) carS[k] = (carS[k] + 30 * DT) % track.length;
      out.push(...wrecks.update(carS, DT, true));
    }
    return out;
  };
  return { cars, wrecks, carS, tick };
}

describe('WreckManager', () => {
  test('a car-to-car impact above the threshold wrecks; below it does not', () => {
    const a = setup([100, 200]);
    a.wrecks.reportImpact(0, 1, C.WRECK_DV_CAR - 1, 0);
    expect(a.tick(DT)).toEqual([]);
    expect(a.wrecks.stateOf(0)).toBe('ok');
    a.wrecks.reportImpact(0, 1, C.WRECK_DV_CAR + 1, 0);
    expect(a.tick(DT)).toEqual([{ carId: 0, byCarId: 1 }]);
    expect(a.wrecks.stateOf(0)).toBe('tumbling');
    expect(a.wrecks.stateOf(1)).toBe('ok');
  });

  test('a barrier impact wrecks only when hard and head-on', () => {
    const a = setup([100]);
    a.wrecks.reportImpact(0, null, C.WRECK_DV_WALL + 5, 0.3);
    a.tick(DT);
    expect(a.wrecks.stateOf(0)).toBe('ok');
    a.wrecks.reportImpact(0, null, C.WRECK_DV_WALL - 5, 0.95);
    a.tick(DT);
    expect(a.wrecks.stateOf(0)).toBe('ok');
    a.wrecks.reportImpact(0, null, C.WRECK_DV_WALL + 5, 0.95);
    expect(a.tick(DT)).toEqual([{ carId: 0, byCarId: null }]);
  });

  test('wreck runs tumbling for 2 s, then ghost for at least 1.5 s, then ok', () => {
    const a = setup([100]);
    a.wrecks.reportImpact(0, null, 99, 1);
    a.tick(DT);
    expect(a.cars[0].assistsEnabled).toBe(false);
    a.tick(C.WRECK_TUMBLE_TIME - 0.1);
    expect(a.wrecks.stateOf(0)).toBe('tumbling');
    a.tick(0.2);
    expect(a.wrecks.stateOf(0)).toBe('ghost');
    expect(a.cars[0].isGhost).toBe(true);
    expect(a.cars[0].assistsEnabled).toBe(true);
    expect(a.cars[0].speed).toBeCloseTo(C.RESPAWN_SPEED, 0);
    a.tick(C.RESPAWN_GHOST_TIME - 0.2);
    expect(a.wrecks.stateOf(0)).toBe('ghost');
    a.tick(0.3);
    expect(a.wrecks.stateOf(0)).toBe('ok');
    expect(a.cars[0].isGhost).toBe(false);
  });

  test('a wrecked car ignores further impacts', () => {
    const a = setup([100, 200]);
    a.wrecks.reportImpact(0, 1, 99, 0);
    a.tick(DT);
    a.wrecks.reportImpact(0, 1, 99, 0);
    expect(a.tick(DT)).toEqual([]);
  });

  test('upside down for more than 1.5 s wrecks; less does not', () => {
    const a = setup([100]);
    const flip = () => {
      const q = a.cars[0].quaternion.clone();
      // Roll the car onto its roof about its own forward axis.
      const roll = { x: 0, y: 0, z: 1, w: 0 };
      a.cars[0].body.setRotation({
        x: q.w * roll.x + q.x * roll.w + q.y * roll.z - q.z * roll.y,
        y: q.w * roll.y - q.x * roll.z + q.y * roll.w + q.z * roll.x,
        z: q.w * roll.z + q.x * roll.y - q.y * roll.x + q.z * roll.w,
        w: q.w * roll.w - q.x * roll.x - q.y * roll.y - q.z * roll.z,
      }, true);
    };
    flip();
    expect(a.cars[0].isUpsideDown).toBe(true);
    a.tick(C.WRECK_UPSIDE_DOWN_TIME - 0.1);
    expect(a.wrecks.stateOf(0)).toBe('ok');
    expect(a.tick(0.2)).toEqual([{ carId: 0, byCarId: null }]);
  });

  test('no progress for 3 s while racing wrecks the car; a parked car before the start is left alone', () => {
    const a = setup([100]);
    for (let i = 0; i < 60 * 5; i++) a.wrecks.update(a.carS, DT, false);
    expect(a.wrecks.stateOf(0)).toBe('ok');
    a.tick(C.WRECK_STUCK_TIME - 0.2, false);
    expect(a.wrecks.stateOf(0)).toBe('ok');
    expect(a.tick(0.4, false)).toEqual([{ carId: 0, byCarId: null }]);
  });

  test('a car that is not being driven is never counted as stuck', () => {
    const a = setup([100]);
    for (let i = 0; i < 60 * 8; i++) a.wrecks.update(a.carS, DT, true, [false]);
    expect(a.wrecks.stateOf(0)).toBe('ok');
    for (let i = 0; i < 60 * 3.2; i++) a.wrecks.update(a.carS, DT, true, [true]);
    expect(a.wrecks.stateOf(0)).toBe('tumbling');
  });

  test('respawn is just behind where the car wrecked, and moves back if another car is there', () => {
    const a = setup([500, 300]);
    expect(a.wrecks.findRespawnS(0, [500, 300])).toBeCloseTo(490, 0);
    const blocked = a.wrecks.findRespawnS(0, [500, 488]);
    expect(blocked).toBeLessThan(480.5);
    expect(blocked).toBeGreaterThan(460);
    // Two cars in the way.
    const twice = a.wrecks.findRespawnS(0, [500, 488, 481].slice(0, 2).concat([481]));
    expect(Math.abs(twice - 488)).toBeGreaterThanOrEqual(8);
    expect(Math.abs(twice - 481)).toBeGreaterThanOrEqual(8);
  });

  test('a ghost stays a ghost while another car is on top of it', () => {
    const a = setup([100, 91]);
    a.wrecks.reportImpact(0, null, 99, 1);
    a.tick(DT, false);
    for (let i = 0; i < 60 * 2.1; i++) a.wrecks.update([100, 91], DT, false);
    expect(a.wrecks.stateOf(0)).toBe('ghost');
    // Park car 1 right where car 0 respawned.
    a.cars[1].teleport(a.cars[0].position.clone(), a.cars[0].quaternion.clone(), 0);
    for (let i = 0; i < 60 * 2; i++) {
      a.cars[1].teleport(a.cars[0].position.clone(), a.cars[0].quaternion.clone(), 0);
      a.wrecks.update([100, 100], DT, false);
    }
    expect(a.wrecks.stateOf(0)).toBe('ghost');
  });
});
