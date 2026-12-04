import { test } from 'vitest';
import { BotDriver } from '../src/ai/botDriver';
import type { BotSkill } from '../src/ai/skill';
import { Simulation, type Difficulty } from '../src/sim/simulation';

const PLAYERS: Record<string, BotSkill> = {
  novice: { cornerGrip: 0.82, brakeMargin: 1.4, steerNoise: 0.03, mistakesPerLap: 2, nitroUse: 0.5, aggression: 0 },
  decent: { cornerGrip: 0.96, brakeMargin: 1.15, steerNoise: 0.015, mistakesPerLap: 0.7, nitroUse: 0.9, aggression: 0 },
  strong: { cornerGrip: 1.06, brakeMargin: 1.0, steerNoise: 0.006, mistakesPerLap: 0.1, nitroUse: 1, aggression: 0 },
};

test('balance', async () => {
  let out = '';
  for (const difficulty of (process.env.DIFFS ?? 'easy,medium,hard').split(',') as Difficulty[]) {
    for (const [name, skill] of Object.entries(PLAYERS)) {
      const sim = await Simulation.create(difficulty);
      const driver = new BotDriver(sim.track, sim.line, skill, 4242);
      const others = sim.cars.slice(1).map((car) => ({ car, s: 0 }));
      let near = 0, steps = 0, minPos = 6, maxPos = 1;
      for (let i = 0; i < 60 * 400 && sim.race.phase !== 'finished'; i++) {
        for (const o of others) o.s = sim.carS[o.car.id];
        sim.step(driver.decide(sim.cars[0], sim.carS[0], sim.nitros[0], others, 1 / 60));
        if (sim.race.phase === 'racing') {
          steps++;
          const me = sim.race.standingOf(0).progress;
          if (sim.cars.slice(1).some((c) => Math.abs(sim.race.standingOf(c.id).progress - me) < 100)) near++;
          if (sim.race.time > 20) { const p = sim.race.standingOf(0).position; minPos = Math.min(minPos, p); maxPos = Math.max(maxPos, p); }
        }
      }
      const st = sim.race.standingOf(0);
      const gaps = sim.race.standings().map((s) => `${s.carId}:${Math.round(s.progress - st.progress)}`).join(' ');
      out += `${difficulty.padEnd(6)} ${name.padEnd(6)} finished P${st.position} in ${st.finishTime?.toFixed(1)} best ${st.bestLap?.toFixed(1)} | near a rival ${(100 * near / steps).toFixed(0)}% | pos range ${minPos}-${maxPos} | wrecks ${sim.wrecks.wreckCount(0)} | gaps ${gaps}\n`;
    }
  }
  process.stdout.write('\n' + out);
}, 600000);
