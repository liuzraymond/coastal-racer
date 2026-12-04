import { test } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { Car } from '../src/car/car';
import { createWorld, initPhysics } from '../src/physics/world';
import { input, realTrack } from '../tests/helpers';

test('car to car variants', async () => {
  await initPhysics();
  let out = '';
  const track = realTrack();
  for (const variant of ['base', 'no-ccd', 'ccd-a-only', 'soft-ccd', 'parked-wheels-off']) {
    const world = createWorld(track).world;
    const a = new Car(world, track, 0), b = new Car(world, track, 1);
    if (variant === 'no-ccd') { a.body.enableCcd(false); b.body.enableCcd(false); }
    if (variant === 'ccd-a-only') { b.body.enableCcd(false); }
    if (variant === 'soft-ccd') { a.body.enableCcd(false); b.body.enableCcd(false); a.body.setSoftCcdPrediction(3); b.body.setSoftCcdPrediction(3); }
    b.placeAt(120, 0, 0); a.placeAt(40, 0, 50);
    let minDist = 99, maxVb = 0, log = '';
    for (let i = 0; i < 60 * 3; i++) {
      a.applyInput(input({ throttle: 1 }), { accelMul: 1, topSpeedMul: 1 }, 1 / 60);
      if (variant !== 'parked-wheels-off') b.applyInput(input({}), { accelMul: 1, topSpeedMul: 1 }, 1 / 60);
      world.step();
      const d = a.position.distanceTo(b.position);
      if (d < 7 && log.length < 400) log += ` [d${d.toFixed(1)} ay${a.position.y.toFixed(2)} by${b.position.y.toFixed(2)} va${a.speed.toFixed(0)}]`;
      minDist = Math.min(minDist, d);
      maxVb = Math.max(maxVb, Math.hypot(b.body.linvel().x, b.body.linvel().z));
    }
    out += `${variant}: minDist ${minDist.toFixed(2)} maxVb ${maxVb.toFixed(1)}${variant === 'base' ? log : ''}\n`;
  }
  void RAPIER;
  process.stdout.write('\n' + out);
});
