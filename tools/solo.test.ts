import { test } from 'vitest';
import { NO_INPUT } from '../src/car/carInput';
import { Simulation } from '../src/sim/simulation';

test('solo', async () => {
  const sim = await Simulation.create('medium', {}, { catchUp: false });
  const drivers = (sim as unknown as { drivers: Map<number, unknown> }).drivers;
  for (const id of [1, 2, 3, 4]) drivers.delete(id);
  const id = 5;
  const car = sim.cars[id];
  let out = '';
  let lastLog = -1, drift = 0;
  for (let i = 0; i < 60 * 140; i++) {
    sim.step(NO_INPUT);
    if (car.isDrifting) drift++;
    const s = sim.carS[id];
    const bucket = Math.floor(sim.race.time * 2);
    if (bucket !== lastLog && sim.race.phase === 'racing') {
      lastLog = bucket;
      const lat = sim.track.project(car.position, s).lateral;
      const tgt = sim.line.speedAt(s, 13.5, 100, 11.5);
      out += `t${sim.race.time.toFixed(1)} s${s.toFixed(0)} v${car.speed.toFixed(0)} tgt${tgt.toFixed(0)} lat${lat.toFixed(1)} off${sim.line.offsetAt(s).toFixed(1)} R${(1 / (Math.abs(sim.track.curvatureAt(s)) + 1e-6)).toFixed(0)} slip${car.slipAngle.toFixed(2)} n${sim.nitros[id].level.toFixed(2)}${sim.nitros[id].mode[0]}${car.isDrifting ? ' D' : ''} in:st${sim.lastInputs[id].steer.toFixed(2)} br${sim.lastInputs[id].brake.toFixed(1)} ${sim.lastInputs[id].drift ? 'Z' : ''}\n`;
    }
    if (sim.race.standingOf(id).lap >= 2 && sim.carS[id] > 300 && sim.carS[id] < 400) break;
  }
  process.stdout.write(`\n${out}\ndrift steps ${drift}, best ${sim.race.standingOf(id).bestLap}\n`);
}, 120000);
