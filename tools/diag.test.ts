// Diagnostic, not part of the suite: npx vitest run --config tools/vitest.diag.ts
import { test } from 'vitest';
import { NO_INPUT } from '../src/car/carInput';
import { Simulation, type Difficulty } from '../src/sim/simulation';

const difficulty = (process.env.DIFF ?? 'medium') as Difficulty;
test('diag', async () => {
  const sim = await Simulation.create(difficulty, {}, { catchUp: false });
  const bots = [1, 2, 3, 4, 5];
  const drift = bots.map(() => 0), boost = bots.map(() => 0), top = bots.map(() => 0), maxNitro = bots.map(() => 0);
  const minSpeed = bots.map(() => 99);
  for (let i = 0; i < 60 * 360 && !bots.every((id) => sim.race.standingOf(id).finished); i++) {
    sim.step(NO_INPUT);
    bots.forEach((id, k) => {
      if (sim.cars[id].isDrifting) drift[k] += 1 / 60;
      if (sim.nitros[id].mode !== 'idle') boost[k] += 1 / 60;
      top[k] = Math.max(top[k], sim.cars[id].speed);
      maxNitro[k] = Math.max(maxNitro[k], sim.nitros[id].level);
      if (sim.race.time > 10) minSpeed[k] = Math.min(minSpeed[k], sim.cars[id].speed);
    });
  }
  const lines = bots.map((id, k) => {
    const st = sim.race.standingOf(id);
    return `bot${id} pos${st.position} finish ${st.finishTime?.toFixed(1)} best ${st.bestLap?.toFixed(1)} drift ${drift[k].toFixed(1)}s boost ${boost[k].toFixed(1)}s top ${top[k].toFixed(0)} min ${minSpeed[k].toFixed(0)} maxNitro ${maxNitro[k].toFixed(2)}`;
  });
  process.stdout.write(`\n[${difficulty}]\n${lines.join('\n')}\n`);
}, 120000);
