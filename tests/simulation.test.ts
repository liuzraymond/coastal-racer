import { describe, expect, test } from 'vitest';
import { Simulation } from '../src/sim/simulation';
import { NO_INPUT } from '../src/car/carInput';
import { input } from './helpers';

describe('Simulation', () => {
  test('six cars on the grid, player last, nobody overlapping', async () => {
    const sim = await Simulation.create('medium');
    expect(sim.cars.length).toBe(6);
    expect(sim.nitros.length).toBe(6);
    sim.step(NO_INPUT);
    const player = sim.race.standingOf(0);
    expect(player.position).toBe(6);
    for (let i = 0; i < 6; i++) {
      for (let j = i + 1; j < 6; j++) {
        expect(sim.cars[i].position.distanceTo(sim.cars[j].position)).toBeGreaterThan(4.5);
      }
    }
  });

  test('cars are held on their grid slots through the countdown', async () => {
    const sim = await Simulation.create('medium');
    sim.step(NO_INPUT);
    const start = sim.cars.map((c) => c.position.clone());
    for (let i = 0; i < 170; i++) sim.step(input({ throttle: 1 }));
    expect(sim.race.phase).toBe('countdown');
    sim.cars.forEach((c, i) => {
      const moved = c.position.clone().sub(start[i]);
      moved.y = 0;
      expect(moved.length()).toBeLessThan(0.5);
    });
  });

  test('after the green light the player car responds to input and its progress is tracked', async () => {
    const sim = await Simulation.create('medium');
    sim.step(NO_INPUT);
    const before = sim.race.standingOf(0).progress;
    expect(before).toBeLessThan(0);
    // 3 s countdown, then 0.9 s of throttle (the bots ahead are parked in this test).
    for (let i = 0; i < 60 * 3.9; i++) sim.step(input({ throttle: 1 }));
    expect(sim.race.phase).toBe('racing');
    expect(sim.cars[0].speed).toBeGreaterThan(6);
    expect(sim.race.standingOf(0).progress).toBeGreaterThan(before + 2);
    expect(sim.carS[0]).toBeGreaterThan(sim.track.length - 60);
  });

  test('X spends the player nitro once the race is running', async () => {
    const sim = await Simulation.create('medium');
    sim.nitros[0].level = 1;
    for (let i = 0; i < 60 * 3.2; i++) sim.step(NO_INPUT);
    sim.step(input({ nitroPressed: true }));
    expect(sim.nitros[0].mode).toBe('burn');
    for (let i = 0; i < 60; i++) sim.step(NO_INPUT);
    expect(sim.nitros[0].level).toBeLessThan(0.8);
  });
});
