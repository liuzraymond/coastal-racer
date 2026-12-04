import { Vector3 } from 'three';
import { Car } from './car/car';
import { COLORS, MAX_STEPS_PER_FRAME, PHYSICS_STEP, TRACK_HALF_WIDTH } from './config';
import { Keyboard } from './input';
import { FixedStepper } from './loop';
import { createWorld, initPhysics } from './physics/world';
import { ChaseCamera } from './render/camera';
import { GameScene } from './render/scene';
import { Track } from './track/track';
import { COASTAL_CIRCUIT } from './track/trackData';

async function boot(): Promise<void> {
  await initPhysics();
  const track = Track.fromControlPoints(COASTAL_CIRCUIT, TRACK_HALF_WIDTH);
  const { world } = createWorld(track);
  const car = new Car(world, track, 0);
  car.placeAt(-20, 0, 0);

  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const scene = new GameScene(canvas, track);
  const view = scene.addCar(COLORS.cars[0]);
  const chase = new ChaseCamera(scene.camera);
  const keyboard = new Keyboard(window);
  const stepper = new FixedStepper(PHYSICS_STEP, MAX_STEPS_PER_FRAME);
  const velocity = new Vector3();
  const boost = { accelMul: 1, topSpeedMul: 1 };

  // Debug handle for driving the game from the console while it is being built.
  (window as unknown as Record<string, unknown>).__game = { car, track, scene };

  let last = performance.now();
  scene.renderer.setAnimationLoop((now) => {
    const frame = (now - last) / 1000;
    last = now;
    const steps = stepper.advance(frame);
    for (let i = 0; i < steps; i++) {
      car.applyInput(keyboard.sample(), boost, PHYSICS_STEP);
      world.step();
      view.capture(car, PHYSICS_STEP);
    }
    const v = car.body.linvel();
    velocity.set(v.x, v.y, v.z);
    view.apply(stepper.alpha);
    chase.update(view.position, view.quaternion, velocity, 0, Math.min(frame, 0.1));
    scene.render(stepper.alpha);
  });
}

void boot();
