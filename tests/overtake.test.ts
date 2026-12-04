import { describe, expect, test } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { NO_INPUT } from '../src/car/carInput';
import * as C from '../src/config';
import { findOtherParty, Simulation } from '../src/sim/simulation';
import { input } from './helpers';

/** A race already under way, with every car moved well apart so tests can stage their own encounters. */
async function staged() {
  const sim = await Simulation.create('medium', {}, { catchUp: false });
  while (sim.race.phase === 'countdown') sim.step(NO_INPUT);
  const drivers = (sim as unknown as { drivers: Map<number, unknown> }).drivers;
  const park = (id: number, s: number, lateral = 6) => { drivers.delete(id); sim.cars[id].placeAt(s, lateral, 0); sim.carS[id] = s; };
  return { sim, drivers, park };
}

describe('overtaking and avoidance', () => {
  test('a fast bot passes a slow car on the straight without contact', async () => {
    const { sim, park } = await staged();
    // Out of the way: the player and three bots, parked hard against the right barrier far round the lap.
    park(0, 1500); park(1, 1540); park(2, 1580); park(3, 1620);
    // Car 4 dawdles down the middle of the main straight; bot 5 arrives behind it.
    const slow = sim.cars[4], fast = sim.cars[5];
    (sim as unknown as { drivers: Map<number, unknown> }).drivers.delete(4);
    slow.placeAt(60, 0, 20); sim.carS[4] = 60;
    fast.placeAt(20, 0, 45); sim.carS[5] = 20;
    let minGap = Infinity;
    for (let i = 0; i < 60 * 8; i++) {
      // Hold the slow car at about 20 m/s, straight.
      slow.body.setLinvel({ x: slow.body.linvel().x, y: slow.body.linvel().y, z: slow.body.linvel().z }, true);
      sim.step(NO_INPUT);
      const v = slow.speed;
      if (v < 20) slow.body.applyImpulse(sim.track.tangentAt(sim.carS[4]).multiplyScalar(C.CAR_MASS * 0.3), true);
      minGap = Math.min(minGap, slow.position.distanceTo(fast.position));
    }
    expect(sim.track.delta(sim.carS[4], sim.carS[5])).toBeGreaterThan(5); // bot 5 is now ahead
    expect(minGap).toBeGreaterThan(2.3); // never closer than two car widths' centres
    expect(sim.wrecks.wreckCount(4)).toBe(0);
    expect(sim.wrecks.wreckCount(5)).toBe(0);
  });

  test('a bot steers round a freshly respawned (ghost) car instead of driving through it', async () => {
    const { sim, park } = await staged();
    park(0, 1500); park(1, 1540); park(2, 1580); park(3, 1620);
    park(4, 140, 0);
    sim.cars[4].setGhost(true);
    const bot = sim.cars[5];
    bot.placeAt(20, 0, 40); sim.carS[5] = 20;
    let minGap = Infinity;
    for (let i = 0; i < 60 * 5; i++) {
      sim.step(NO_INPUT);
      minGap = Math.min(minGap, bot.position.distanceTo(sim.cars[4].position));
    }
    expect(minGap).toBeGreaterThan(2.3);
  });

  test('a simulation can be disposed, freeing its physics world', async () => {
    const sim = await Simulation.create('medium');
    sim.step(NO_INPUT);
    expect(() => sim.dispose()).not.toThrow();
  });

  test('a player who sits still after the start is not wrecked for it', async () => {
    const sim = await Simulation.create('medium', {}, { catchUp: false });
    for (let i = 0; i < 60 * 12; i++) sim.step(NO_INPUT);
    expect(sim.race.phase).toBe('racing');
    expect(sim.wrecks.wreckCount(0)).toBe(0);
  });

  test('a bot steers round a stationary car on the racing line', async () => {
    const { sim, park } = await staged();
    park(0, 1500); park(1, 1540); park(2, 1580); park(3, 1620);
    park(4, 140, 0); // dead centre of the straight
    const bot = sim.cars[5];
    bot.placeAt(20, 0, 40); sim.carS[5] = 20;
    let minGap = Infinity;
    for (let i = 0; i < 60 * 5; i++) {
      sim.step(NO_INPUT);
      minGap = Math.min(minGap, bot.position.distanceTo(sim.cars[4].position));
    }
    expect(sim.track.delta(140, sim.carS[5])).toBeGreaterThan(30);
    expect(minGap).toBeGreaterThan(2.3);
    expect(sim.wrecks.wreckCount(5)).toBe(0);
  });
});

describe('impacts', () => {
  async function ramParkedCar(shockwave: boolean) {
    const impacts: number[] = [], wrecked: [number, number | null][] = [];
    const sim = await Simulation.create('medium', {
      onImpact: (id) => impacts.push(id),
      onWreck: (id, by) => wrecked.push([id, by]),
    }, { catchUp: false });
    while (sim.race.phase === 'countdown') sim.step(NO_INPUT);
    const drivers = (sim as unknown as { drivers: Map<number, unknown> }).drivers;
    for (const id of [1, 2, 3, 4, 5]) { drivers.delete(id); sim.cars[id].placeAt(1500 + id * 40, 6, 0); sim.carS[id] = 1500 + id * 40; }
    sim.cars[1].placeAt(120, 0, 0); sim.carS[1] = 120;
    sim.cars[0].placeAt(40, 0, 50); sim.carS[0] = 40;
    if (shockwave) { sim.nitros[0].level = 1; sim.step(input({ throttle: 1, shockwavePressed: true })); }
    for (let i = 0; i < 60 * 4; i++) sim.step(input({ throttle: 1 }));
    return { sim, impacts, wrecked };
  }

  test('driving flat out into a parked car wrecks it, but an ordinary hit earns no takedown', async () => {
    const { sim, impacts, wrecked } = await ramParkedCar(false);
    expect(impacts).toContain(0);
    expect(impacts).toContain(1);
    expect(wrecked.some(([id]) => id === 1)).toBe(true);
    expect(wrecked.some(([id, by]) => id === 1 && by === 0)).toBe(false);
    expect(sim.nitros[0].level).toBeLessThan(C.NITRO_TAKEDOWN_GAIN * 0.5);
  });

  test('a shockwave hit is a takedown: the attacker survives, is credited, and is paid when the shockwave ends', async () => {
    const { sim, wrecked } = await ramParkedCar(true);
    expect(wrecked.some(([id, by]) => id === 1 && by === 0)).toBe(true);
    expect(sim.wrecks.wreckCount(0)).toBe(0);
    expect(sim.nitros[0].mode).toBe('idle');
    expect(sim.nitros[0].level).toBeGreaterThanOrEqual(C.NITRO_TAKEDOWN_GAIN * 0.9);
  });

  test('the other party to an impact must be close and must have been knocked too', () => {
    const at = (x: number) => ({ x, y: 0, z: 0 });
    // Car 1 is alongside but felt nothing: car 0 hit the barrier, not car 1.
    expect(findOtherParty(0, [13, 0, 0], [at(0), at(3), at(40)], [false, false, false])).toBeNull();
    expect(findOtherParty(0, [13, 6, 0], [at(0), at(3), at(40)], [false, false, false])).toBe(1);
    // Too far away, or a ghost, never counts.
    expect(findOtherParty(0, [13, 6, 9], [at(0), at(9), at(40)], [false, false, false])).toBeNull();
    expect(findOtherParty(0, [13, 6, 0], [at(0), at(3), at(40)], [false, true, false])).toBeNull();
    // The nearest knocked car wins.
    expect(findOtherParty(0, [13, 6, 6], [at(0), at(4), at(-3)], [false, false, false])).toBe(2);
  });

  test('scraping along a barrier costs speed but does not wreck', async () => {
    const sim = await Simulation.create('medium', {}, { catchUp: false });
    while (sim.race.phase === 'countdown') sim.step(NO_INPUT);
    const drivers = (sim as unknown as { drivers: Map<number, unknown> }).drivers;
    for (const id of [1, 2, 3, 4, 5]) { drivers.delete(id); sim.cars[id].placeAt(1500 + id * 40, 6, 0); sim.carS[id] = 1500 + id * 40; }
    sim.cars[0].placeAt(40, 0, 55); sim.carS[0] = 40;
    // Steer gently right into the barrier and keep the throttle on.
    for (let i = 0; i < 60 * 3; i++) sim.step(input({ throttle: 1, steer: i < 40 ? 0.5 : 0.15 }));
    expect(sim.wrecks.wreckCount(0)).toBe(0);
    expect(sim.cars[0].speed).toBeGreaterThan(25);
    expect(sim.track.delta(40, sim.carS[0])).toBeGreaterThan(100);
  });

  test('hitting a barrier at 30 degrees keeps most of the speed and straightens the car', async () => {
    const sim = await Simulation.create('medium', {}, { catchUp: false });
    while (sim.race.phase === 'countdown') sim.step(NO_INPUT);
    const drivers = (sim as unknown as { drivers: Map<number, unknown> }).drivers;
    for (const id of [1, 2, 3, 4, 5]) { drivers.delete(id); sim.cars[id].placeAt(1500 + id * 40, 6, 0); sim.carS[id] = 1500 + id * 40; }
    const car = sim.cars[0];
    car.placeAt(40, 0, 0);
    // Turn the car 30 degrees to its right and send it at the barrier at 50 m/s.
    const q = car.quaternion.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -Math.PI / 6));
    car.teleport(car.position.clone(), q, 50);
    sim.carS[0] = 40;
    for (let i = 0; i < 60 * 1.5; i++) sim.step(input({ throttle: 1 }));
    expect(sim.wrecks.wreckCount(0)).toBe(0);
    expect(car.speed).toBeGreaterThan(42);
    const forward = new Vector3(0, 0, 1).applyQuaternion(car.quaternion);
    expect(forward.dot(sim.track.tangentAt(sim.carS[0]))).toBeGreaterThan(0.97);
  });

  test('the road is 18 m wide between the barriers', async () => {
    const sim = await Simulation.create('medium');
    expect(sim.track.halfWidth).toBe(9);
    sim.dispose();
  });

  test('a wrecked player car is back on the road, moving, a few seconds later', async () => {
    const sim = await Simulation.create('medium', {}, { catchUp: false });
    while (sim.race.phase === 'countdown') sim.step(NO_INPUT);
    sim.wrecks.reportImpact(0, null, 99, 1);
    sim.step(NO_INPUT);
    expect(sim.wrecks.stateOf(0)).toBe('tumbling');
    for (let i = 0; i < 60 * 2.2; i++) sim.step(input({ throttle: 1, steer: 1 }));
    expect(sim.wrecks.stateOf(0)).toBe('ghost');
    const lateral = sim.track.project(sim.cars[0].position, sim.carS[0]).lateral;
    expect(Math.abs(lateral)).toBeLessThan(3);
    expect(sim.cars[0].speed).toBeGreaterThan(10);
  });
});
