import { describe, expect, test } from 'vitest';
import { NO_INPUT } from '../src/car/carInput';
import { TRACK_HALF_WIDTH } from '../src/config';
import { Simulation, type Difficulty } from '../src/sim/simulation';

interface Result {
  wrecks: number[];
  finished: boolean[];
  finishTime: (number | null)[];
  bestLap: (number | null)[];
  drifted: boolean[];
  usedNitro: boolean[];
  maxLateral: number;
}

/** Runs a whole race with the player parked on the grid and catch-up off. */
async function runRace(difficulty: Difficulty): Promise<Result> {
  const sim = await Simulation.create(difficulty, {}, { catchUp: false });
  const bots = [1, 2, 3, 4, 5];
  const drifted = bots.map(() => false), usedNitro = bots.map(() => false);
  let maxLateral = 0;
  const done = () => bots.every((id) => sim.race.standingOf(id).finished);
  for (let i = 0; i < 60 * 360 && !done(); i++) {
    sim.step(NO_INPUT);
    bots.forEach((id, k) => {
      if (sim.cars[id].isDrifting) drifted[k] = true;
      if (sim.nitros[id].mode !== 'idle') usedNitro[k] = true;
    });
    if (i % 6 === 0) {
      for (const id of bots) {
        maxLateral = Math.max(maxLateral, Math.abs(sim.track.project(sim.cars[id].position, sim.carS[id]).lateral));
      }
    }
  }
  const st = bots.map((id) => sim.race.standingOf(id));
  return {
    finished: st.map((s) => s.finished),
    finishTime: st.map((s) => s.finishTime),
    bestLap: st.map((s) => s.bestLap),
    drifted, usedNitro, maxLateral,
    wrecks: bots.map((id) => sim.wrecks.wreckCount(id)),
  };
}

describe('bots race the circuit', () => {
  const results = new Map<Difficulty, Result>();
  const get = async (d: Difficulty) => {
    if (!results.has(d)) results.set(d, await runRace(d));
    return results.get(d)!;
  };

  test.each(['easy', 'medium', 'hard'] as Difficulty[])('all five bots finish three laps on %s', async (d) => {
    const r = await get(d);
    expect(r.finished).toEqual([true, true, true, true, true]);
    expect(r.maxLateral).toBeLessThan(TRACK_HALF_WIDTH + 0.5);
  }, 120000);

  test('on medium the fastest bot laps in 50 to 75 seconds', async () => {
    const r = await get('medium');
    const best = Math.min(...r.bestLap.map((v) => v!));
    expect(best).toBeGreaterThan(50);
    expect(best).toBeLessThan(75);
  }, 120000);

  test('the hard winner beats the easy winner by at least 5 seconds', async () => {
    const easy = Math.min(...(await get('easy')).finishTime.map((v) => v!));
    const hard = Math.min(...(await get('hard')).finishTime.map((v) => v!));
    expect(easy - hard).toBeGreaterThan(5);
  }, 240000);

  test('on medium the finishing order follows skill within one place', async () => {
    const r = await get('medium');
    // Bot ids 1..5 are slow to fast, so finish times should mostly fall.
    const order = [0, 1, 2, 3, 4].sort((a, b) => r.finishTime[a]! - r.finishTime[b]!);
    order.forEach((bot, place) => expect(Math.abs((4 - bot) - place)).toBeLessThanOrEqual(1));
  }, 120000);

  test('on medium no bot wrecks more than three times', async () => {
    const r = await get('medium');
    for (const count of r.wrecks) expect(count).toBeLessThanOrEqual(3);
  }, 120000);

  test('bots drift and use nitro during a race', async () => {
    const r = await get('medium');
    expect(r.drifted.filter(Boolean).length).toBeGreaterThanOrEqual(3);
    expect(r.usedNitro.filter(Boolean).length).toBeGreaterThanOrEqual(3);
  }, 120000);
});
