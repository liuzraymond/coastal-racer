import { test } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { NO_INPUT } from '../src/car/carInput';
import { Simulation } from '../src/sim/simulation';
import { input } from '../tests/helpers';

test('wall trace', async () => {
  let out = '';
  const sim = await Simulation.create('medium', {
    onImpact: (id, dv) => { if (id === 0) out += `  impact dv${dv.toFixed(1)}\n`; },
    onWreck: (id) => { out += `  WRECK ${id}\n`; },
  }, { catchUp: false });
  while (sim.race.phase === 'countdown') sim.step(NO_INPUT);
  const drivers = (sim as unknown as { drivers: Map<number, unknown> }).drivers;
  for (const id of [1, 2, 3, 4, 5]) { drivers.delete(id); sim.cars[id].placeAt(1500 + id * 40, 6, 0); sim.carS[id] = 1500 + id * 40; }
  const car = sim.cars[0];
  car.placeAt(40, 0, 0);
  const q = car.quaternion.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -Math.PI / 6));
  car.teleport(car.position.clone(), q, 50);
  sim.carS[0] = 40;
  for (let i = 0; i < 90; i++) {
    sim.step(input({ throttle: 1 }));
    const f = new Vector3(0, 0, 1).applyQuaternion(car.quaternion);
    if (i % 4 === 0) out += `i${i} s${sim.carS[0].toFixed(0)} lat${sim.carLateral[0].toFixed(1)} v${car.speed.toFixed(1)} head${f.dot(sim.track.tangentAt(sim.carS[0])).toFixed(2)} up${new Vector3(0,1,0).applyQuaternion(car.quaternion).y.toFixed(2)} y${car.position.y.toFixed(1)} st${sim.wrecks.stateOf(0)}\n`;
  }
  process.stdout.write('\n' + out);
});
