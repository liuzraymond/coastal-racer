import { expect, test } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';

test('Rapier initialises and steps a world under Node', async () => {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 10, 0));
  world.createCollider(RAPIER.ColliderDesc.ball(0.5), body);
  world.step();
  expect(body.translation().y).toBeLessThan(10);
});
