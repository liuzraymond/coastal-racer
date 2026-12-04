import { Vector3 } from 'three';
import type { Difficulty } from './ai/skill';
import { NO_INPUT, type CarInput } from './car/carInput';
import { COLORS, FINISH_BRAKE, MAX_STEPS_PER_FRAME, PHYSICS_STEP, RESULTS_DELAY } from './config';
import { Keyboard } from './input';
import { FixedStepper } from './loop';
import { ChaseCamera } from './render/camera';
import { GameScene } from './render/scene';
import { PLAYER_ID, Simulation } from './sim/simulation';
import { Sfx } from './audio/sfx';
import { Hud } from './ui/hud';
import { Screens } from './ui/screens';
import './ui/hud.css';

type Mode = 'title' | 'race' | 'paused' | 'results';

const BEST_LAP_KEY = 'racer.bestLap';
const NAMES = ['You', 'Okafor', 'Lindqvist', 'Marchetti', 'Tanaka', 'Reyes'];

function loadBestLap(): number | null {
  try {
    const v = parseFloat(localStorage.getItem(BEST_LAP_KEY) ?? '');
    return isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

function saveBestLap(v: number): void {
  try { localStorage.setItem(BEST_LAP_KEY, String(v)); } catch { /* storage may be unavailable */ }
}

async function boot(): Promise<void> {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const ui = document.getElementById('ui') as HTMLElement;
  const keyboard = new Keyboard(window);
  const stepper = new FixedStepper(PHYSICS_STEP, MAX_STEPS_PER_FRAME);
  const sfx = new Sfx();
  const hud = new Hud(ui);
  const screens = new Screens(ui);
  const velocity = new Vector3();

  let mode: Mode = 'title';
  let difficulty: Difficulty = 'medium';
  let bestLap = loadBestLap();
  let sim!: Simulation;
  let goTimer = 0;
  let finishedFor = 0;
  let lastCount: number | null = null;
  let lastNitroMode = 'idle';
  let titleAngle = 0;

  const events = {
    onImpact(carId: number, dv: number) {
      if (carId !== PLAYER_ID) return;
      chase.shake(Math.min(1, dv / 18));
      sfx.impact(Math.min(1, dv / 25));
    },
    onWreck(carId: number, by: number | null) {
      if (carId === PLAYER_ID) hud.flash('WRECKED', 'bad');
      else if (by === PLAYER_ID) { hud.flash('TAKEDOWN', 'good'); sfx.chime(); }
    },
    onNearMiss(carId: number) {
      if (carId === PLAYER_ID) hud.flash('NEAR MISS', 'good');
    },
  };

  sim = await Simulation.create(difficulty, events);
  const scene = new GameScene(canvas, sim.track);
  const chase = new ChaseCamera(scene.camera);

  const bindSim = () => {
    scene.clearCars();
    for (const car of sim.cars) scene.addCar(COLORS.cars[car.id % COLORS.cars.length]);
    sim.cars.forEach((car, i) => scene.cars[i].capture(car, PHYSICS_STEP));
    stepper.reset();
    chase.snap();
    hud.attach(sim);
    goTimer = 0;
    finishedFor = 0;
    lastCount = null;
    lastNitroMode = 'idle';
  };

  let starting = false;
  const startRace = async (d: Difficulty) => {
    if (starting) return;
    starting = true;
    difficulty = d;
    screens.hide();
    sfx.resume();
    const previous = sim;
    sim = await Simulation.create(difficulty, events);
    previous.dispose();
    starting = false;
    bindSim();
    hud.setVisible(true);
    keyboard.sample();
    mode = 'race';
  };

  const toTitle = () => {
    mode = 'title';
    hud.setVisible(false);
    sfx.silence();
    screens.showTitle(difficulty, bestLap, (d) => { sfx.resume(); void startRace(d); });
  };

  const showResults = () => {
    mode = 'results';
    sfx.silence();
    const playerBest = sim.race.standingOf(PLAYER_ID).bestLap;
    const newBest = playerBest !== null && (bestLap === null || playerBest < bestLap);
    if (newBest) { bestLap = playerBest; saveBestLap(playerBest!); }
    screens.showResults(
      sim.race.standings(), PLAYER_ID, NAMES, sim.track.length, sim.race.laps, bestLap, newBest,
      () => void startRace(difficulty), toTitle,
    );
  };

  const pause = () => {
    if (mode !== 'race' || sim.race.phase === 'finished') return;
    mode = 'paused';
    sfx.silence();
    screens.showPause(
      () => { screens.hide(); stepper.reset(); keyboard.sample(); sfx.resume(); mode = 'race'; },
      () => void startRace(difficulty),
      toTitle,
    );
  };
  // Leaving the tab or window mid-race pauses it, so nothing is lost and the engine sound stops.
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  window.addEventListener('blur', pause);

  bindSim();
  toTitle();

  const stepSim = (input: CarInput) => {
    sim.step(input);
    sim.cars.forEach((car, i) => scene.cars[i].capture(car, PHYSICS_STEP));
  };

  // Debug handle: lets the game be driven and fast-forwarded from the console.
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__game = {
    get sim() { return sim; },
    scene,
    start: startRace,
    fastForward(seconds: number, input: Partial<CarInput> = {}) {
      for (let i = 0; i < Math.round(seconds / PHYSICS_STEP); i++) stepSim({ ...NO_INPUT, ...input });
    },
  };

  let last = performance.now();
  scene.renderer.setAnimationLoop((now) => {
    const frame = Math.min(0.25, (now - last) / 1000);
    last = now;
    const menu = keyboard.drainMenuEvents();

    if (mode === 'race') {
      if (menu.includes('pause') && sim.race.phase !== 'finished') {
        pause();
      } else {
        const steps = stepper.advance(frame);
        for (let i = 0; i < steps; i++) {
          // After the flag the car slows itself down rather than sailing into the next corner.
          const coasting = { ...NO_INPUT, brake: sim.cars[PLAYER_ID].speed > 3 ? FINISH_BRAKE : 0 };
          const input = sim.race.phase === 'finished' ? coasting : keyboard.sample();
          stepSim(input);
        }
      }
    } else {
      keyboard.sample(); // discard key edges while a menu is open
      screens.handle(menu);
    }

    // Countdown and messages.
    if (mode === 'race') {
      if (sim.race.phase === 'countdown') {
        const n = Math.ceil(sim.race.countdown);
        if (n !== lastCount) { lastCount = n; sfx.countdownBeep(false); }
        hud.showCountdown(n);
        goTimer = 0.9;
      } else if (goTimer > 0) {
        if (lastCount !== 0) { lastCount = 0; sfx.countdownBeep(true); }
        hud.showCountdown('GO');
        goTimer -= frame;
      } else {
        hud.showCountdown(null);
      }
      const nitroMode = sim.nitros[PLAYER_ID].mode;
      if (nitroMode !== lastNitroMode) {
        if (nitroMode === 'perfect') { hud.flash('PERFECT NITRO', 'good'); sfx.chime(); }
        if (nitroMode === 'shockwave') hud.flash('SHOCKWAVE', 'good');
        lastNitroMode = nitroMode;
      }
      if (sim.race.phase === 'finished') {
        finishedFor += frame;
        if (finishedFor > RESULTS_DELAY) showResults();
      }
      const input = sim.lastInputs[PLAYER_ID] ?? NO_INPUT;
      sfx.update(sim.cars[PLAYER_ID].speed, input.throttle, sim.cars[PLAYER_ID].isDrifting, nitroMode);
    }

    // Draw.
    sim.cars.forEach((car, i) => {
      const input = sim.lastInputs[car.id] ?? NO_INPUT;
      scene.cars[i].setEffects(input.brake > 0, sim.nitros[car.id].intensity, car.isGhost);
      scene.cars[i].apply(stepper.alpha);
    });
    const playerView = scene.cars[PLAYER_ID];
    if (mode === 'title') {
      // Slow orbit round the grid behind the title screen.
      titleAngle += frame * 0.1;
      const c = playerView.position;
      const cam = scene.camera.position.set(c.x + Math.cos(titleAngle) * 20, c.y + 5, c.z + Math.sin(titleAngle) * 20);
      // Aim to the left of the cars so they sit in the right-hand half, clear of the menu.
      const ax = c.x - cam.x, az = c.z - cam.z;
      const len = Math.hypot(ax, az) || 1;
      scene.camera.lookAt(c.x + (az / len) * 7, c.y + 1, c.z - (ax / len) * 7);
      scene.camera.fov = 50;
      scene.camera.updateProjectionMatrix();
      chase.snap();
    } else {
      const v = sim.cars[PLAYER_ID].body.linvel();
      velocity.set(v.x, v.y, v.z);
      chase.update(playerView.position, playerView.quaternion, velocity, sim.nitros[PLAYER_ID].intensity, mode === 'race' ? frame : 0);
    }
    if (mode !== 'title') hud.update(sim, frame);
    scene.render(stepper.alpha);
  });
}

void boot();
