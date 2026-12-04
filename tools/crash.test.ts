import { test } from 'vitest';
import { NO_INPUT } from '../src/car/carInput';
import { Simulation } from '../src/sim/simulation';
import { input } from '../tests/helpers';

test('crash trace', async () => {
  let out = '';
  for (const mode of ['car', 'wall']) {
    const sim = await Simulation.create('medium', {
      onImpact: (id, dv) => { out += `  impact car${id} dv${dv.toFixed(1)}\n`; },
      onWreck: (id, by) => { out += `  WRECK car${id} by ${by}\n`; },
    }, { catchUp: false });
    while (sim.race.phase === 'countdown') sim.step(NO_INPUT);
    const drivers = (sim as unknown as { drivers: Map<number, unknown> }).drivers;
    for (const id of [1, 2, 3, 4, 5]) { drivers.delete(id); sim.cars[id].placeAt(1500 + id * 40, 6, 0); sim.carS[id] = 1500 + id * 40; }
    if (mode === 'car') { sim.cars[1].placeAt(120, 0, 0); sim.carS[1] = 120; }
    sim.cars[0].placeAt(40, 0, mode === 'car' ? 50 : 55); sim.carS[0] = 40;
    out += `[${mode}]\n`;
    for (let i = 0; i < 60 * 3; i++) {
      sim.step(mode === 'car' ? input({ throttle: 1 }) : input({ throttle: 1, steer: i < 40 ? 0.5 : 0.15 }));
      if (i % 6 === 0) out += `t${(i / 60).toFixed(1)} s${sim.carS[0].toFixed(0)} lat${sim.carLateral[0].toFixed(1)} v${sim.cars[0].speed.toFixed(0)} up${sim.cars[0].isUpsideDown ? 'DOWN' : 'ok'} st${sim.wrecks.stateOf(0)} | c1 s${sim.carS[1].toFixed(0)} v${sim.cars[1].speed.toFixed(0)}\n`;
    }
  }
  process.stdout.write('\n' + out);
});
