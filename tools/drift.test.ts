import { test } from 'vitest';
import { initPhysics } from '../src/physics/world';
import { flatWorld, input, realTrack, run } from '../tests/helpers';

test('drift trace', async () => {
  await initPhysics();
  const { world, car } = flatWorld(realTrack());
  run(world, car, 3.4, () => input({ throttle: 1 }));
  let out = '';
  let px = car.position.x, pz = car.position.z, ph = 0;
  const log = (label: string) => (t: number) => {
    if (Math.round(t * 60) % 12 === 0) {
      const w = car.body.angvel();
      const v = car.body.linvel();
      const heading = Math.atan2(v.x, v.z);
      out += `${label} t${t.toFixed(1)} v${car.speed.toFixed(1)} slip${car.slipAngle.toFixed(2)} yaw${(-w.y).toFixed(2)} pathYaw${(((heading - ph + 3 * Math.PI) % (2 * Math.PI) - Math.PI) / -0.2).toFixed(2)} wheels${car.wheelsOnGround} ${car.isDrifting ? 'D' : ''}\n`;
      ph = heading; px = car.position.x; pz = car.position.z;
    }
  };
  run(world, car, 1.0, () => input({ throttle: 1, steer: 1 }), undefined, log('grip '));
  run(world, car, 3.0, () => input({ throttle: 1, steer: 1, drift: true }), undefined, log('drift'));
  run(world, car, 1.0, () => input({ throttle: 1 }), undefined, log('exit '));
  void px; void pz;
  process.stdout.write('\n' + out);
});
