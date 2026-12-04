# Arcade racing game implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A browser 3D arcade racer: one coastal circuit, the player against five bots, drift and nitro, physical crashes, HUD with mini map.

**Architecture:** A fixed 60 Hz simulation (Rapier physics, cars, race rules, bots) that has no dependency on rendering, so the same code runs headless in tests. Three.js reads simulation state each frame and draws it with interpolation. HUD and menus are HTML over the canvas.

**Tech Stack:** TypeScript, Vite, Three.js (WebGLRenderer), `@dimforge/rapier3d-compat`, Vitest.

**Spec:** `racing-game-design.md` (same folder). Read it before starting any task.

## Global constraints

- Keys: arrows, Z, X, C. Esc pauses. No other key may be required.
- Simulation code (`src/track`, `src/physics`, `src/car/car.ts`, `src/car/nitro.ts`, `src/race`, `src/ai`, `src/sim`) must not import the DOM, the renderer, or any mesh module. It may import `three` for vector math only.
- Every tuning number lives in `src/config.ts`. No magic numbers elsewhere.
- Physics step is fixed at 1/60 s. At most 5 steps per rendered frame; extra time is dropped.
- Bots act only through `CarInput`. The only exception is the catch-up engine multiplier, capped at 1.05.
- Difficulty changes bot skill values only.
- Rendering: one directional light, no post-processing, at most 200 draw calls, 60 fps at 1080p on the reference Mac.
- No downloaded assets. Geometry, textures and sounds are generated in code.
- Colors are natural (tarmac grey, sea blue, sand, green), not neon.
- Units: metres, seconds, radians, kilograms. Speeds in config are m/s with the km/h value in a comment.
- Before using any Rapier vehicle API, read `node_modules/@dimforge/rapier3d-compat/control/ray_cast_vehicle_controller.d.ts`. The online docs are thin and method names in this plan are from memory.
- Commit after every task with a conventional message (`feat:`, `test:`, `chore:`).

## Review focus

1. The tab is hidden and then shown again, producing one very long frame. Expected: the race does not jump ahead or tunnel cars through barriers. Test in Task 2.
2. The window loses focus while a key is held. Expected: the key is released, the car does not keep steering or burning nitro. Test in Task 3.
3. A car drives backward over the start line and forward again. Expected: no lap is counted. Test in Task 8.
4. A car respawns where another car already is. Expected: the respawn point moves back along the track until it is clear. Test in Task 12.
5. Two cars cross the finish line in the same physics step. Expected: a stable, deterministic order by distance past the line. Test in Task 8.

## File structure

```
index.html
src/main.ts                 boot, screens, frame loop
src/config.ts               all tuning constants
src/loop.ts                 fixed-step accumulator
src/input.ts                keyboard to CarInput and menu events
src/track/trackData.ts      control points of the circuit
src/track/track.ts          Track: sampled closed curve, queries
src/track/trackMesh.ts      road and barrier geometry (render + collider arrays)
src/track/scenery.ts        sea, cliffs, rocks, palms, sky
src/physics/world.ts        Rapier init, world, static track colliders
src/car/car.ts              Car: rigid body, wheels, drift, boost
src/car/nitro.ts            Nitro state machine (pure)
src/car/carMesh.ts          low-poly car model
src/race/race.ts            phases, laps, checkpoints, ranking
src/race/wreck.ts           wreck detection, respawn
src/ai/racingLine.ts        lateral offset and speed profiles
src/ai/skill.ts             bot skills, difficulty, catch-up
src/ai/botDriver.ts         bot produces CarInput
src/sim/simulation.ts       owns world, cars, race, bots; step(dt)
src/render/scene.ts         renderer, light, sync meshes to sim
src/render/camera.ts        chase camera
src/ui/hud.ts  src/ui/minimap.ts  src/ui/screens.ts
src/audio/sfx.ts
tests/*.test.ts
```

Shared types, defined in `src/car/car.ts` and used everywhere:

```ts
export interface CarInput {
  throttle: number;        // 0..1
  brake: number;           // 0..1, reverses when nearly stopped
  steer: number;           // -1 left .. +1 right
  drift: boolean;          // held
  nitroPressed: boolean;   // true only on the step the key went down
  shockwavePressed: boolean;
}
export const NO_INPUT: CarInput;
```

---

## Milestone 1: track and a drivable car

### Task 1: Project scaffold

**Files:** Create `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/main.ts`, `src/config.ts`, `.gitignore`, `tests/smoke.test.ts`.

**Produces:** scripts `dev`, `build`, `test` (`vitest run`), `typecheck` (`tsc --noEmit`).

- [ ] Step 1: `git init`; `npm create vite@latest . -- --template vanilla-ts`; install `three`, `@dimforge/rapier3d-compat`, dev `vitest`, `@types/three`.
- [ ] Step 2: Write `tests/smoke.test.ts`: `await RAPIER.init()` then `new RAPIER.World({x:0,y:-9.81,z:0})` steps once without throwing. This proves Rapier runs under Node.
- [ ] Step 3: Run `npm test`. Expected: 1 passed.
- [ ] Step 4: `src/main.ts` renders a spinning cube full-window to prove Three.js works. Run `npm run dev` and look.
- [ ] Step 5: Commit.

### Task 2: Fixed-step loop

**Files:** Create `src/loop.ts`, `tests/loop.test.ts`.

**Produces:**
```ts
export class FixedStepper {
  constructor(stepSeconds: number, maxStepsPerFrame: number);
  /** Returns the number of steps to run now. */
  advance(frameSeconds: number): number;
  /** 0..1 fraction toward the next step, for interpolation. */
  readonly alpha: number;
}
```

- [ ] Step 1: Tests. `advance(1/60)` returns 1. `advance(1/120)` twice returns 0 then 1. `advance(10)` returns 5 and a following `advance(1/60)` returns 1 (the backlog was dropped; Review focus 1). `alpha` is 0.5 after `advance(1/120)`.
- [ ] Step 2: Run, expect failure. Implement. Run, expect pass. Commit.

### Task 3: Input

**Files:** Create `src/input.ts`, `tests/input.test.ts`.

**Produces:**
```ts
export class Keyboard {
  constructor(target: EventTarget);        // window in the game, a stub in tests
  /** Call once per physics step; edge flags are true for one call. */
  sample(): CarInput;
  /** Menu events since last call: 'up' | 'down' | 'confirm' | 'pause'. */
  drainMenuEvents(): MenuEvent[];
}
```
Mapping: ArrowUp throttle 1, ArrowDown brake 1, ArrowLeft/Right steer -1/+1 (both held gives 0), KeyZ drift and menu confirm, KeyX nitro, KeyC shockwave, Escape pause. Use `event.code`. Call `preventDefault` on arrows so the page does not scroll.

- [ ] Step 1: Tests with a plain `EventTarget` and synthetic `{type, code}` events. Holding X gives `nitroPressed` true on the first `sample()` only. Key auto-repeat (`repeat: true`) does not retrigger the edge. A `blur` event releases every key (Review focus 2). Left plus Right gives steer 0.
- [ ] Step 2: Fail, implement, pass, commit.

### Task 4: Track curve

**Files:** Create `src/track/track.ts`, `src/track/trackData.ts`, `tests/track.test.ts`.

**Produces:**
```ts
export interface ControlPoint { x: number; y: number; z: number; bank: number }
export interface Projection { s: number; lateral: number }   // lateral: metres right of centre
export class Track {
  static fromControlPoints(points: ControlPoint[], halfWidth: number): Track;
  readonly length: number;
  readonly halfWidth: number;                 // config TRACK_HALF_WIDTH = 7
  pointAt(s: number, out?: Vector3): Vector3; // s wraps modulo length
  tangentAt(s: number, out?: Vector3): Vector3;
  rightAt(s: number, out?: Vector3): Vector3; // includes bank
  upAt(s: number, out?: Vector3): Vector3;
  curvatureAt(s: number): number;             // signed, 1/m, positive = right turn
  /** Nearest centre-line point; searches near hintS when given. */
  project(pos: Vector3, hintS?: number): Projection;
  /** Signed shortest distance along the track from a to b, in (-length/2, length/2]. */
  delta(a: number, b: number): number;
}
export const COASTAL_CIRCUIT: ControlPoint[];
```
Approach: closed centripetal Catmull-Rom through the control points, resampled into a table at 1 m arc-length spacing. Queries interpolate the table. `project` scans the table within 60 m of `hintS`, or the whole table when no hint is given.

`COASTAL_CIRCUIT` must have: total length 2300 to 2700 m, a start straight of at least 350 m, one hairpin with radius 18 to 25 m, minimum radius elsewhere 40 m, height range at least 20 m, one crest, and a 120 m stretch flagged for the tunnel (export `TUNNEL_RANGE: [number, number]` in metres). The centre line must never come within 30 m of itself except at the join.

- [ ] Step 1: Tests on a 100 m radius circle built from 12 control points: `length` within 1% of 628.3; `curvatureAt` within 5% of 0.01 everywhere; `project` of a point 3 m outside returns `lateral` near -3 or +3 according to turn direction; `pointAt(s + length)` equals `pointAt(s)`; `delta(length - 5, 5)` is 10.
- [ ] Step 2: Tests on `COASTAL_CIRCUIT` asserting every property in the paragraph above.
- [ ] Step 3: Fail, implement `Track`, then tune `COASTAL_CIRCUIT` until Step 2 passes. Commit.

### Task 5: Track geometry, physics world, scene

**Files:** Create `src/track/trackMesh.ts`, `src/physics/world.ts`, `src/render/scene.ts`, `tests/trackMesh.test.ts`.

**Produces:**
```ts
// trackMesh.ts (no three Mesh objects here; plain arrays so sim code can use it)
export interface TriMesh { positions: Float32Array; indices: Uint32Array }
export function buildRoad(track: Track): TriMesh;          // cross-section every 2 m
export function buildBarriers(track: Track): TriMesh;      // both sides, 1.2 m high, at ±halfWidth
// world.ts
export async function initPhysics(): Promise<void>;        // RAPIER.init once
export function createWorld(track: Track): RAPIER.World;   // gravity -9.81·2, road + barrier trimesh colliders
// scene.ts
export class GameScene { constructor(canvas: HTMLCanvasElement, track: Track); render(camera): void; resize(): void }
```
Barrier collider friction is 0.05 so glancing hits slide. Collision groups: `GROUP_TRACK`, `GROUP_CAR`, `GROUP_GHOST` constants in `world.ts`.

- [ ] Step 1: Tests: road vertex count equals `2 * ceil(length / 2)`; every index is in range; a downward ray from 5 m above `pointAt(s)` hits the road collider within 5.1 m for 50 values of `s`; a horizontal ray from the centre toward `rightAt(s)` hits a barrier at `halfWidth` ± 0.3 m.
- [ ] Step 2: Fail, implement, pass.
- [ ] Step 3: `GameScene` draws the road (grey, dashed centre line via vertex colors) and barriers. `main.ts` shows it with a free orbit view. Look at the whole lap in the browser and fix any twisted or overlapping sections in `trackData.ts`.
- [ ] Step 4: Commit.

### Task 6: Car physics with drift (the controller decision)

**Files:** Create `src/car/car.ts`, `src/car/carMesh.ts`, `src/render/camera.ts`, `tests/car.test.ts`. Modify `src/main.ts`, `src/config.ts`.

**Produces:**
```ts
export class Car {
  constructor(world: RAPIER.World, track: Track, id: number);
  readonly id: number;
  placeAt(s: number, lateral: number, speed: number): void;
  /** Call once per physics step before world.step(). boost comes from Nitro. */
  applyInput(input: CarInput, boost: Boost, dt: number): void;
  readonly position: Vector3; readonly quaternion: Quaternion;
  readonly speed: number;          // m/s along forward axis
  readonly slipAngle: number;      // radians between heading and velocity
  readonly isDrifting: boolean;    // drift held and |slipAngle| > DRIFT_MIN_SLIP
  readonly isAirborne: boolean;    // no wheel in contact
  readonly isUpsideDown: boolean;
  readonly body: RAPIER.RigidBody;
  enginePowerMul: number;          // 1 by default; catch-up sets up to 1.05
  setGhost(on: boolean): void;     // collide with track only
}
export interface Boost { accelMul: number; topSpeedMul: number }
export function buildCarMesh(color: number): THREE.Group;
export class ChaseCamera { constructor(camera: PerspectiveCamera); update(car: Car, boostAmount: number, dt: number): void; shake(strength: number): void }
```
Starting values in `config.ts` (expect to tune): mass 1200 kg, chassis cuboid 1.9 × 0.5 × 4.4 m, centre of mass lowered 0.3 m, wheel radius 0.34, suspension rest 0.3, top speed 69.4 m/s (250 km/h), 0 to 100 km/h in about 3 s, max steer 0.55 rad at rest falling to 0.12 rad at top speed, downforce 0.6 × speed² N, air-righting torque when airborne, `DRIFT_MIN_SLIP` 0.15 rad. Drift: while `drift` is held with steer input, rear side-friction stiffness drops to 35% and a yaw assist torque is added toward the steer direction; on release, stiffness returns over 0.3 s. Speed above `topSpeed * boost.topSpeedMul` gets no engine force.

Approach: `world.createVehicleController(body)` with four wheels. Keep all controller calls inside `car.ts` so a switch to hand-written wheel forces changes this one file.

- [ ] Step 1: Headless tests on a flat 2 km plane world (helper in the test file) and on the real track:
  - full throttle for 20 s reaches 66 to 70 m/s and never exceeds 70;
  - 0 to 27.8 m/s takes 2.5 to 3.5 s;
  - at 69 m/s with zero steer for 10 s, lateral drift from a straight line is under 1 m and the car stays upright;
  - at 30 m/s, full steer without drift keeps `|slipAngle|` under 0.15; with drift held it exceeds 0.3 within 1 s and `isDrifting` is true;
  - releasing drift brings `|slipAngle|` under 0.1 within 1 s;
  - with `boost = {accelMul: 1, topSpeedMul: 1.2}` top speed reaches 80 to 84 m/s;
  - driven over the crest on the real track at 60 m/s, the car lands and is upright 2 s later.
- [ ] Step 2: Fail, implement, tune until pass.
- [ ] Step 3: Wire `main.ts`: `Keyboard` → `Car` → `ChaseCamera`, one car on the grid, drive in the browser. Camera sits 6.5 m behind and 2.4 m above, FOV 62° rising to 75° at top speed.
- [ ] Step 4: Decision gate, driving by hand: stable at 250 km/h, crest without flipping, a held slide through the hairpin with Z. If any fails after an hour of tuning, replace the controller with four manual ray casts and spring, drive and lateral forces inside `car.ts`, keeping the `Car` interface and the tests.
- [ ] Step 5: Commit.

## Milestone 2: nitro and shockwave

### Task 7: Nitro state machine and its wiring

**Files:** Create `src/car/nitro.ts`, `tests/nitro.test.ts`. Modify `src/config.ts`, `src/main.ts`, `src/render/camera.ts`.

**Produces:**
```ts
export type NitroMode = 'idle' | 'burn' | 'perfect' | 'shockwave';
export class Nitro {
  level: number;                       // 0..1
  readonly mode: NitroMode;
  readonly boost: Boost;               // {1,1} when idle
  /** 0..1 marker position while the perfect window is open, else null. */
  readonly marker: number | null;
  fillMul: number;                     // 1 by default; catch-up may raise it
  add(amount: number): void;           // scaled by fillMul, clamped to 1, ignored during shockwave
  pressNitro(): void;
  pressShockwave(): void;
  update(dt: number): void;
}
export function nitroGainPerSecond(car: Pick<Car,'speed'|'slipAngle'|'isDrifting'|'isAirborne'>): number;
```
Config values: `BURN_DRAIN` 0.25/s; burn boost `{1.5, 1.2}`; perfect boost `{1.9, 1.3}`; `PERFECT_SWEEP` 0.8 s; `PERFECT_ZONE` [0.55, 0.75]; shockwave needs `level >= 0.999`, lasts 2.0 s, boost `{2.5, 1.45}`, drains the bar linearly to 0; `TRICKLE` 0.01/s; drift gain up to 0.20/s (scales with `|slipAngle|` up to 0.6 rad and with speed up to 41.7 m/s); airtime 0.15/s; `NEAR_MISS_GAIN` 0.08; `TAKEDOWN_GAIN` 0.5.

Rules: `pressNitro` in idle with `level > 0.05` starts burn and opens the sweep. In burn with the marker inside the zone it switches to perfect. In burn otherwise, or in perfect, it returns to idle and keeps the level. It does nothing during shockwave. A burn or perfect ends in idle when the level reaches 0.

- [ ] Step 1: Tests, one per rule above, plus: a full bar in burn empties in 4.0 s ± one step; the marker is null after 0.8 s; `pressShockwave` at level 0.9 does nothing; shockwave ends in idle at level 0 after 2.0 s; `add` during shockwave leaves the level unchanged; `fillMul = 1.5` makes `add(0.1)` add 0.15.
- [ ] Step 2: Fail, implement, pass.
- [ ] Step 3: Wire into `main.ts` (gain each step, presses from `CarInput`, `boost` into `applyInput`). Camera FOV adds up to 10° scaled by `topSpeedMul`. Drive and check the loop feels right; adjust config.
- [ ] Step 4: Commit.

## Milestone 3: race rules, HUD, mini map

### Task 8: Race state

**Files:** Create `src/race/race.ts`, `tests/race.test.ts`.

**Produces:**
```ts
export type RacePhase = 'countdown' | 'racing' | 'finished';
export interface Standing { carId: number; position: number; lap: number; progress: number;
  finished: boolean; finishTime: number | null; bestLap: number | null; currentLapTime: number; wrongWay: boolean }
export class Race {
  constructor(track: Track, carIds: number[], laps: number);   // laps = 3
  readonly phase: RacePhase;
  readonly countdown: number;            // seconds left, 3 → 0
  readonly time: number;                 // seconds since green
  /** s values per car this step; call once per physics step. */
  update(carS: Map<number, number>, dt: number): void;
  standings(): Standing[];               // sorted by position
  standingOf(carId: number): Standing;
  /** True during countdown: cars must be held still. */
  readonly holdCars: boolean;
}
```
Rules: 8 checkpoints at equal spacing. A lap counts when the car crosses s = 0 forward after passing all 8 in order since its last counted lap. `progress = lap * length + s`. Ranking: finished cars by finish time, then the rest by progress; ties by lower `carId`. Finish time is interpolated inside the step from the distance past the line. `wrongWay` is true after 1 s of decreasing s. The phase becomes `finished` when the player (id 0) finishes; unfinished bots are then ranked by progress.

- [ ] Step 1: Tests: countdown lasts 3 s and `time` stays 0 through it; a car moving 50 m/s completes lap 1 at the right time; reversing over the line and returning counts no lap (Review focus 3); skipping from checkpoint 2 to 6 counts no lap; two cars crossing in one step are ordered by distance past the line, and by id when equal (Review focus 5); `wrongWay` turns on after 1 s; the phase is `finished` when car 0 completes lap 3.
- [ ] Step 2: Fail, implement, pass, commit.

### Task 9: Simulation container

**Files:** Create `src/sim/simulation.ts`, `tests/simulation.test.ts`. Modify `src/main.ts` to use it.

**Produces:**
```ts
export type Difficulty = 'easy' | 'medium' | 'hard';
export interface SimEvents { onImpact?(carId: number, dv: number): void; onWreck?(carId: number, byCarId: number | null): void;
  onNearMiss?(carId: number): void }
export class Simulation {
  static async create(difficulty: Difficulty, events?: SimEvents): Promise<Simulation>;
  readonly track: Track; readonly cars: Car[]; readonly nitros: Nitro[]; readonly race: Race;
  readonly carS: number[];                         // latest projection per car
  /** Advance one fixed step. playerInput drives car 0. */
  step(playerInput: CarInput): void;
}
```
Grid: two columns at lateral ±2.5 m, rows 9 m apart, behind s = 0. The player (id 0) is in the last slot. Bots are ids 1 to 5. Until Task 10, bots receive `NO_INPUT`.

- [ ] Step 1: Test: after `create('medium')`, 6 cars exist, car 0 has the lowest starting progress, no two cars overlap, and 180 steps of `NO_INPUT` leave every car within 0.5 m of its slot (cars are held in countdown).
- [ ] Step 2: Fail, implement, pass, commit.

### Task 10: HUD and mini map

**Files:** Create `src/ui/hud.ts`, `src/ui/minimap.ts`, `src/ui/hud.css`, `tests/minimap.test.ts`. Modify `index.html`, `src/main.ts`.

**Produces:**
```ts
export class Hud { constructor(root: HTMLElement); update(sim: Simulation): void; showCountdown(n: number | 'GO' | null): void }
export class Minimap { constructor(canvas: HTMLCanvasElement, track: Track); draw(cars: {x: number; z: number; isPlayer: boolean}[]): void }
export function fitTrackToBox(track: Track, sizePx: number, paddingPx: number): (x: number, z: number) => [number, number];
```
Layout: speed in km/h bottom right; nitro bar bottom centre with the perfect zone drawn while `marker` is not null; position ("3 / 6") and lap ("LAP 2 / 3") top left; current and best lap time top right; mini map 180 px square bottom left, north up, track outline 3 px, bots as 4 px grey dots, player as a 6 px orange dot drawn last; "WRONG WAY" centred when `wrongWay`. The track outline is drawn once to an offscreen canvas.

- [ ] Step 1: Tests for `fitTrackToBox`: every track point maps inside `[padding, size - padding]`, the aspect ratio is preserved, and the mapped bounding box touches the padding on its longer axis.
- [ ] Step 2: Fail, implement, pass. Build the HUD, check it in the browser at 1280×720 and 1920×1080. Commit.

## Milestone 4: bots

### Task 11: Racing line, skills, bot driver

**Files:** Create `src/ai/racingLine.ts`, `src/ai/skill.ts`, `src/ai/botDriver.ts`, `tests/racingLine.test.ts`, `tests/skill.test.ts`, `tests/botRace.test.ts`. Modify `src/sim/simulation.ts`.

**Produces:**
```ts
// racingLine.ts
export class RacingLine {
  constructor(track: Track);
  offsetAt(s: number): number;                       // metres right of centre, within ±(halfWidth - 2)
  /** Speed limit at s for a given lateral-acceleration budget (m/s²). */
  speedAt(s: number, lateralAccel: number, topSpeed: number, brakeDecel: number): number;
}
// skill.ts
export interface BotSkill { cornerGrip: number;   // 0.75..1.0, scales lateral accel budget
  brakeMargin: number;   // 1.0..1.4, multiplies braking distance
  steerNoise: number;    // radians of look-ahead jitter
  mistakesPerLap: number; nitroUse: number;       // 0..1 probability of using a good chance
  aggression: number }   // 0..1
export const BASE_SKILLS: BotSkill[];               // 5 entries, slow to fast
export function skillsFor(difficulty: Difficulty): BotSkill[];
export interface CatchUp { skill: BotSkill; nitroFillMul: number; enginePowerMul: number }
export function applyCatchUp(skill: BotSkill, gapToPlayer: number): CatchUp;  // gap > 0 means bot is ahead
// botDriver.ts
export class BotDriver {
  constructor(track: Track, line: RacingLine, skill: BotSkill, seed: number);
  setSkill(skill: BotSkill): void;
  decide(self: Car, selfS: number, nitro: Nitro, others: {car: Car; s: number}[], dt: number): CarInput;
}
```
Racing line: offset is proportional to smoothed curvature looking 40 m ahead, pushing the car to the outside before a corner and the inside at its apex, clamped to ±5 m. Speed profile: `v = sqrt(lateralAccel / |κ|)` capped at top speed, then a backward pass so that `v` never requires more than `brakeDecel`. Config: `BOT_LATERAL_ACCEL` 14 m/s², `BOT_BRAKE_DECEL` 12 m/s².

Driver: pure pursuit toward the line point `8 + 0.35 * speed` metres ahead. Throttle or brake to track `speedAt` with `cornerGrip` and `brakeMargin` applied. Drift is held when the target point bearing exceeds 0.35 rad and speed is over 25 m/s. Nitro: press when the next 150 m of `speedAt` is above current speed plus 5 m/s and a seeded random draw is under `nitroUse`; press shockwave under the same condition when the bar is full. A mistake is a 0.4 s late brake at a random corner. All randomness comes from a seeded PRNG so races replay identically.

`BASE_SKILLS.cornerGrip` is [0.80, 0.85, 0.90, 0.94, 0.98]. `skillsFor` adds -0.06, 0, +0.04 to `cornerGrip` for easy, medium, hard (capped at 1.0) and scales `mistakesPerLap` by 1.5, 1, 0.5.

Catch-up: `f = clamp(gap / 300, -1, 1)`. If `f > 0` (bot ahead): `cornerGrip *= 1 - 0.05 f`, `brakeMargin *= 1 + 0.1 f`. If `f < 0`: mistakes go to 0, `cornerGrip` rises toward 1.0 by `|f|`, `nitroFillMul = 1 + 0.5 |f|`, and `enginePowerMul = 1 + 0.05 * max(0, (|f| - 0.5) * 2)`. Within 40 m of the player nothing changes.

- [ ] Step 1: `racingLine.test.ts`: `|offsetAt|` never exceeds `halfWidth - 2`; `speedAt` in the hairpin is 15 to 22 m/s at 14 m/s²; `speedAt` never drops between adjacent metres by more than braking allows; on the start straight it equals top speed.
- [ ] Step 2: `skill.test.ts`: hard is faster than easy for every bot; `applyCatchUp(skill, 0)` returns the skill unchanged with both multipliers 1; at gap +300 `cornerGrip` is 5% lower; at gap -300 `enginePowerMul` is 1.05 and never higher for any gap; at gap -100 `enginePowerMul` is 1.
- [ ] Step 3: `botRace.test.ts` (slow, 60 s timeout each): for each difficulty, run `Simulation` with `NO_INPUT` for the player until every bot finishes 3 laps or 6 simulated minutes pass. Assert all 5 bots finish; the fastest bot's best lap is 50 to 75 s on medium; hard's winner beats easy's winner by at least 5 s; finishing order on medium matches skill order within one place.
- [ ] Step 4: Fail, implement, wire bots and catch-up into `Simulation.step`, tune until pass.
- [ ] Step 5: Race them in the browser. Commit.

## Milestone 5: overtaking and crashes

### Task 12: Overtaking, collisions, wrecks, respawn

**Files:** Create `src/race/wreck.ts`, `tests/wreck.test.ts`, `tests/overtake.test.ts`. Modify `src/ai/botDriver.ts`, `src/sim/simulation.ts`, `src/config.ts`.

**Produces:**
```ts
export type WreckState = 'ok' | 'tumbling' | 'ghost';
export class WreckManager {
  constructor(track: Track, cars: Car[]);
  stateOf(carId: number): WreckState;
  /** Report a contact from the physics event queue. otherCarId null means barrier. */
  reportImpact(carId: number, otherCarId: number | null, deltaV: number, headOnFactor: number): void;
  /** Returns ids wrecked this step with who caused it. */
  update(carS: number[], dt: number): { carId: number; byCarId: number | null }[];
  findRespawnS(carId: number, carS: number[]): number;
}
```
Config: `WRECK_DV_CAR` 12 m/s; `WRECK_DV_WALL` 25 m/s and only when `headOnFactor` (cosine between velocity and wall normal) is above 0.8; upside down for 1.5 s; less than 5 m of progress in 3 s while racing; tumble 2.0 s; respawn at 16.7 m/s (60 km/h) on the centre line; ghost 1.5 s. A wrecked car ignores input while tumbling. Takedown: when the hitting car `isDrifting` or its nitro mode is `shockwave`, the impulse on the other car is multiplied by 1.8 (drift) or 2.5 (shockwave) by applying an extra impulse along the contact normal, and the hitter gets `TAKEDOWN_GAIN` if the other car wrecks within 1 s. Near miss: passing another car with a side gap under 1.5 m and closing speed over 5.6 m/s gives `NEAR_MISS_GAIN` once per pair per 3 s.

`findRespawnS`: start at the car's last valid s minus 10 m; while any other car is within 8 m along the track, move back 8 m (Review focus 4).

Overtaking in `BotDriver.decide`: if another car is 3 to 25 m ahead, within 2.5 m laterally, and slower by 2 m/s or more, shift the target offset 3.5 m toward the side with more free road and hold it until 6 m past. Treat tumbling cars as obstacles at any speed difference. With `aggression > 0.7` on hard only, when alongside the player (within 3 m along, 2 to 4 m to the side) and drifting or in shockwave, steer into them for up to 0.5 s.

- [ ] Step 1: `wreck.test.ts` with `WreckManager` driven directly: car impact at 13 m/s wrecks, at 11 does not; wall impact at 30 m/s with head-on 0.9 wrecks, with head-on 0.3 does not; upside down for 1.4 s does not wreck, 1.6 s does; states run ok → tumbling (2.0 s) → ghost (1.5 s) → ok; `findRespawnS` skips an occupied point.
- [ ] Step 2: `overtake.test.ts` in the full simulation: place a bot with top skill 30 m behind a bot whose input is forced to half throttle on the start straight; the fast bot is ahead within 15 s and neither wrecked. Place a stationary tumbling car on the line; an approaching bot passes without touching it.
- [ ] Step 3: Extend `botRace.test.ts`: with collisions on, all bots still finish on every difficulty, and no bot wrecks more than 3 times per race on medium.
- [ ] Step 4: Fail, implement, pass. Drive and crash in the browser; add camera shake through `onImpact`. Commit.

## Milestone 6: front end, sound, scenery, performance

### Task 13: Screens and game flow

**Files:** Create `src/ui/screens.ts`. Modify `src/main.ts`, `index.html`, `src/ui/hud.css`.

**Produces:** `class Screens { showTitle(onStart: (d: Difficulty) => void): void; showPause(onResume, onQuit): void; showResults(standings: Standing[], onRestart): void; hide(): void }`

Flow: title (difficulty list, Up/Down moves, Z confirms, Medium preselected) → countdown 3, 2, 1, GO → race → results (order, race time, best lap, best lap ever from `localStorage` key `racer.bestLap`, wrapped in try/catch) → Z restarts with the same difficulty, Esc returns to title. Esc during a race pauses the stepper. The title screen lists the controls.

- [ ] Step 1: Implement. Step 2: Play a full race on each difficulty in the browser from title to results and back. Step 3: Commit.

### Task 14: Scenery

**Files:** Create `src/track/scenery.ts`. Modify `src/render/scene.ts`.

Sea plane, a terrain skirt falling from the road edge to the sea on one side and rising to cliffs on the other, a tunnel shell over `TUNNEL_RANGE`, instanced rocks and palms placed by a seeded PRNG at least 3 m outside the barriers, a start gantry, a gradient sky dome, fog matched to the horizon color. Car shadows are blob quads. Scenery has no colliders.

- [ ] Step 1: Implement. Step 2: Check `renderer.info.render.calls` is at most 200 and frame time stays under 16.7 ms for a full lap at 1080p. Step 3: Commit.

### Task 15: Sound

**Files:** Create `src/audio/sfx.ts`. Modify `src/main.ts`.

**Produces:** `class Sfx { resume(): void; update(speed: number, throttle: number, drifting: boolean, nitroMode: NitroMode): void; impact(strength: number): void; countdownBeep(final: boolean): void }`

Web Audio only: a sawtooth engine tone whose pitch follows speed, filtered noise for tire squeal and nitro, a short noise burst for impacts. The audio context starts on the first key press. Cut this task first if the work runs long.

- [ ] Step 1: Implement. Step 2: Listen through a race. Step 3: Commit.

### Task 16: Tuning and final check

- [ ] Step 1: Play three races on each difficulty. Targets: on medium a competent player finishes 2nd to 4th and is within 100 m of another car for most of the race; easy is winnable on a first try; hard needs clean drifting and good nitro use. Adjust `config.ts` only.
- [ ] Step 2: Run `npm test`, `npm run typecheck`, `npm run build`. All pass.
- [ ] Step 3: Check the five Review focus behaviors by hand in the browser.
- [ ] Step 4: Commit.
