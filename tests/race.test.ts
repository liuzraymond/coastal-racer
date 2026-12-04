import { describe, expect, test } from 'vitest';
import { Race } from '../src/race/race';
import { realTrack } from './helpers';

const DT = 1 / 60;
const track = realTrack();
const L = track.length;

/** Drives a set of cars by giving each a speed function; returns helpers. */
function harness(ids: number[], startS: number[], laps = 3) {
  const race = new Race(track, ids, laps);
  const s = new Map(ids.map((id, i) => [id, startS[i]]));
  const wrap = (v: number) => ((v % L) + L) % L;
  const step = (speeds: Record<number, number>) => {
    for (const id of ids) s.set(id, wrap(s.get(id)! + (speeds[id] ?? 0) * DT));
    race.update(s, DT);
  };
  const green = () => { while (race.phase === 'countdown') step({}); };
  return { race, s, step, green };
}

describe('Race', () => {
  test('countdown lasts 3 seconds, holds the cars, and race time stays at zero', () => {
    const { race, step } = harness([0], [L - 20]);
    expect(race.phase).toBe('countdown');
    expect(race.holdCars).toBe(true);
    expect(race.countdown).toBeCloseTo(3, 5);
    for (let i = 0; i < 179; i++) step({});
    expect(race.phase).toBe('countdown');
    expect(race.time).toBe(0);
    step({}); step({});
    expect(race.phase).toBe('racing');
    expect(race.holdCars).toBe(false);
  });

  test('a car at 50 m/s starts lap 1 at the line and completes it one lap later', () => {
    const { race, step, green } = harness([0], [L - 20]);
    green();
    expect(race.standingOf(0).lap).toBe(1);
    const stepsToLine = Math.ceil(20 / (50 * DT));
    for (let i = 0; i < stepsToLine; i++) step({ 0: 50 });
    expect(race.standingOf(0).progress).toBeGreaterThanOrEqual(0);
    expect(race.standingOf(0).bestLap).toBeNull();
    const lapSteps = Math.ceil(L / (50 * DT));
    for (let i = 0; i < lapSteps; i++) step({ 0: 50 });
    const st = race.standingOf(0);
    expect(st.lap).toBe(2);
    expect(st.bestLap).toBeCloseTo(L / 50, 1);
    expect(st.currentLapTime).toBeLessThan(0.1);
  });

  test('reversing over the line and coming back counts no lap', () => {
    const { race, step, green } = harness([0], [L - 20]);
    green();
    for (let i = 0; i < 60; i++) step({ 0: 30 });   // 30 m: 10 m past the line, lap 1 begun
    for (let i = 0; i < 60; i++) step({ 0: -30 });  // back over the line
    for (let i = 0; i < 90; i++) step({ 0: 30 });   // forward over it again
    const st = race.standingOf(0);
    expect(st.lap).toBe(1);
    expect(st.bestLap).toBeNull();
    expect(st.progress).toBeLessThan(40);
    expect(st.progress).toBeGreaterThan(0);
  });

  test('a lap with skipped checkpoints does not count', () => {
    const { race, s, step, green } = harness([0], [L - 20]);
    green();
    for (let i = 0; i < 60; i++) step({ 0: 30 });
    // Teleport from just after checkpoint 2 to just before checkpoint 6.
    while (s.get(0)! < (2 * L) / 9 + 5) step({ 0: 60 });
    s.set(0, (6 * L) / 9 - 5);
    while (s.get(0)! > 100) step({ 0: 60 });
    for (let i = 0; i < 60; i++) step({ 0: 60 });
    const st = race.standingOf(0);
    expect(st.lap).toBe(1);
    expect(st.bestLap).toBeNull();
  });

  test('cars are ranked by progress; ties go to the lower id', () => {
    const { race, step, green } = harness([0, 1, 2], [L - 30, L - 20, L - 20]);
    green();
    step({});
    expect(race.standings().map((x) => x.carId)).toEqual([1, 2, 0]);
    for (let i = 0; i < 120; i++) step({ 0: 40, 1: 20, 2: 20 });
    expect(race.standings().map((x) => x.carId)).toEqual([0, 1, 2]);
    expect(race.standingOf(0).position).toBe(1);
    expect(race.standingOf(2).position).toBe(3);
  });

  test('two cars finishing in the same step are ordered by distance past the line', () => {
    const { race, s, step, green } = harness([0, 1, 2], [L - 20, L - 20, L - 20], 1);
    green();
    for (let i = 0; i < 60; i++) step({ 0: 30, 1: 30, 2: 30 }); // all on lap 1
    while (s.get(0)! < L - 3 && s.get(0)! > 5) step({ 0: 60, 1: 60, 2: 60 });
    // One step from the line: car 1 goes furthest past it, cars 0 and 2 tie.
    const a = s.get(0)!;
    s.set(0, a); s.set(1, a); s.set(2, a);
    race.update(s, DT);
    step({ 0: (L - a + 0.4) / DT, 1: (L - a + 0.9) / DT, 2: (L - a + 0.4) / DT });
    const order = race.standings();
    expect(order.every((x) => x.finished)).toBe(true);
    expect(order.map((x) => x.carId)).toEqual([1, 0, 2]);
    expect(order[0].finishTime!).toBeLessThan(order[1].finishTime!);
  });

  test('wrongWay turns on after a second of going backwards and off when going forwards', () => {
    const { race, step, green } = harness([0], [100]);
    green();
    for (let i = 0; i < 50; i++) step({ 0: -20 });
    expect(race.standingOf(0).wrongWay).toBe(false);
    for (let i = 0; i < 15; i++) step({ 0: -20 });
    expect(race.standingOf(0).wrongWay).toBe(true);
    for (let i = 0; i < 5; i++) step({ 0: 20 });
    expect(race.standingOf(0).wrongWay).toBe(false);
  });

  test('the race finishes when the player completes the last lap; others are ranked by progress', () => {
    const { race, step, green } = harness([0, 1], [L - 20, L - 30], 3);
    green();
    let guard = 0;
    while (race.phase !== 'finished' && guard++ < 60 * 400) step({ 0: 80, 1: 40 });
    expect(race.phase).toBe('finished');
    const [first, second] = race.standings();
    expect(first.carId).toBe(0);
    expect(first.finished).toBe(true);
    expect(first.lap).toBe(3);
    expect(first.finishTime!).toBeCloseTo((3 * L + 20) / 80, 0);
    expect(second.finished).toBe(false);
    // Time stops with the race.
    const t = race.time;
    step({ 0: 80, 1: 40 });
    expect(race.time).toBe(t);
  });
});
