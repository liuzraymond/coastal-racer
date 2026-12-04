import type RAPIER from '@dimforge/rapier3d-compat';
import { Car } from '../car/car';
import { NO_INPUT, type CarInput } from '../car/carInput';
import { Nitro, nitroGainPerSecond } from '../car/nitro';
import { BotDriver, type OtherCar } from '../ai/botDriver';
import { RacingLine } from '../ai/racingLine';
import { applyCatchUp, skillsFor, type BotSkill, type Difficulty } from '../ai/skill';
import * as C from '../config';
import { createWorld, initPhysics, type PhysicsWorld } from '../physics/world';
import { Race } from '../race/race';
import { WreckManager } from '../race/wreck';
import { Track } from '../track/track';
import { COASTAL_CIRCUIT } from '../track/trackData';

export type { Difficulty } from '../ai/skill';

export interface SimOptions {
  /** Rubber banding; on by default. Tests turn it off for repeatable lap times. */
  catchUp?: boolean;
}

export interface SimEvents {
  onImpact?(carId: number, deltaV: number): void;
  onWreck?(carId: number, byCarId: number | null): void;
  onNearMiss?(carId: number): void;
}

export const PLAYER_ID = 0;

/**
 * Who a car hit, given how much every car's velocity changed this step.
 * It is the nearest car in touching distance that was itself knocked; if there is none,
 * the car hit a barrier. A car that is merely alongside is not blamed.
 */
export function findOtherParty(
  id: number, deltaV: number[], positions: { x: number; y: number; z: number }[], ghosts: boolean[],
): number | null {
  let other: number | null = null, best = C.IMPACT_PAIR_DISTANCE;
  const p = positions[id];
  for (let o = 0; o < positions.length; o++) {
    if (o === id || ghosts[o] || deltaV[o] < C.IMPACT_PAIR_MIN_DV) continue;
    const q = positions[o];
    const d = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z);
    if (d < best) { best = d; other = o; }
  }
  return other;
}

const IDLE_BOOST = { accelMul: 1, topSpeedMul: 1 };

/** Owns the physics world, the cars, the race and the bots. No rendering. */
export class Simulation {
  readonly track: Track;
  readonly physics: PhysicsWorld;
  readonly world: RAPIER.World;
  readonly cars: Car[] = [];
  readonly nitros: Nitro[] = [];
  readonly race: Race;
  /** Latest position along the track for each car. */
  readonly carS: number[] = [];
  /** The input each car was given on the latest step (for brake lights, sounds and effects). */
  readonly lastInputs: CarInput[] = [];
  private readonly sMap = new Map<number, number>();
  readonly line: RacingLine;
  private readonly drivers = new Map<number, BotDriver>();
  private readonly baseSkills = new Map<number, BotSkill>();
  private readonly others: OtherCar[][] = [];
  private readonly catchUp: boolean;
  readonly wrecks: WreckManager;
  /** Metres right of the centre line for each car. */
  readonly carLateral: number[] = [];
  private readonly preVel: { x: number; z: number }[] = [];
  private readonly wasAttacking: (false | 'drift' | 'shockwave')[] = [];
  private readonly lastHitBy: { by: number; at: number; takedown: boolean }[] = [];
  private readonly nearMissAt = new Map<number, number>();
  private clock = 0;
  private readonly wallAssistUntil: number[] = [];

  static async create(difficulty: Difficulty, events: SimEvents = {}, options: SimOptions = {}): Promise<Simulation> {
    await initPhysics();
    return new Simulation(difficulty, events, options);
  }

  private constructor(readonly difficulty: Difficulty, protected readonly events: SimEvents, options: SimOptions) {
    this.catchUp = options.catchUp ?? true;
    this.track = Track.fromControlPoints(COASTAL_CIRCUIT, C.TRACK_HALF_WIDTH);
    this.physics = createWorld(this.track);
    this.world = this.physics.world;

    // Grid: two columns. Bots fill it front to back, fastest first; the player is last.
    const slotOf = (id: number) => (id === PLAYER_ID ? C.CAR_COUNT - 1 : C.CAR_COUNT - 1 - id);
    for (let id = 0; id < C.CAR_COUNT; id++) {
      const slot = slotOf(id);
      const s = this.track.length - (C.GRID_FIRST_ROW + Math.floor(slot / 2) * C.GRID_ROW_SPACING + (slot % 2) * 3);
      const car = new Car(this.world, this.track, id);
      car.placeAt(s, slot % 2 === 0 ? -C.GRID_LATERAL : C.GRID_LATERAL, 0);
      this.cars.push(car);
      this.nitros.push(new Nitro());
      this.carS.push(s);
      this.sMap.set(id, s);
    }
    this.race = new Race(this.track, this.cars.map((c) => c.id), C.RACE_LAPS, PLAYER_ID);

    this.wrecks = new WreckManager(this.track, this.cars);
    for (let i = 0; i < this.cars.length; i++) {
      this.carLateral.push(0);
      this.preVel.push({ x: 0, z: 0 });
      this.wasAttacking.push(false);
      this.lastHitBy.push({ by: -1, at: -Infinity, takedown: false });
      this.wallAssistUntil.push(-Infinity);
    }

    this.line = new RacingLine(this.track);
    const skills = skillsFor(difficulty);
    for (const car of this.cars) {
      this.others.push(this.cars.filter((o) => o !== car).map((o) => ({ car: o, s: 0, isPlayer: o.id === PLAYER_ID })));
      if (car.id === PLAYER_ID) continue;
      const skill = skills[car.id - 1];
      this.baseSkills.set(car.id, skill);
      this.drivers.set(car.id, new BotDriver(this.track, this.line, skill, 1000 + car.id * 7919));
    }
  }

  private botInput(car: Car, dt: number): CarInput {
    const driver = this.drivers.get(car.id);
    if (!driver) return NO_INPUT;
    const nitro = this.nitros[car.id];
    if (this.catchUp) {
      const gap = this.race.standingOf(car.id).progress - this.race.standingOf(PLAYER_ID).progress;
      const c = applyCatchUp(this.baseSkills.get(car.id)!, gap);
      driver.setSkill(c.skill);
      nitro.fillMul = c.nitroFillMul;
      car.enginePowerMul = c.enginePowerMul;
    }
    const others = this.others[car.id];
    for (const o of others) {
      o.s = this.carS[o.car.id];
      o.wrecked = this.wrecks.stateOf(o.car.id) === 'tumbling';
    }
    return driver.decide(car, this.carS[car.id], nitro, others, dt);
  }

  /** Advance one fixed step. playerInput drives car 0. */
  step(playerInput: CarInput): void {
    const dt = C.PHYSICS_STEP;
    const hold = this.race.holdCars;
    this.clock += dt;

    for (const car of this.cars) {
      const nitro = this.nitros[car.id];
      const tumbling = this.wrecks.stateOf(car.id) === 'tumbling';
      let input: CarInput = NO_INPUT;
      if (!hold && !tumbling) input = car.id === PLAYER_ID ? playerInput : this.botInput(car, dt);

      if (!hold && !tumbling) {
        if (input.shockwavePressed) nitro.pressShockwave();
        if (input.nitroPressed) nitro.pressNitro();
        nitro.add(nitroGainPerSecond(car) * dt);
      }
      if (!hold) nitro.update(dt);
      this.wasAttacking[car.id] = tumbling ? false
        : nitro.mode === 'shockwave' ? 'shockwave' : car.isDrifting ? 'drift' : false;
      this.lastInputs[car.id] = input;
      car.applyInput(input, tumbling ? IDLE_BOOST : nitro.boost, dt);
      if (hold) {
        const v = car.body.linvel();
        car.body.setLinvel({ x: 0, y: Math.min(v.y, 0), z: 0 }, true);
      }
      // Rubbing along a barrier scrubs speed.
      if (Math.abs(this.carLateral[car.id]) > this.track.halfWidth - C.CAR_HALF_EXTENTS.x - C.SCRAPE_MARGIN) {
        const sv = car.body.linvel();
        const sp = Math.hypot(sv.x, sv.z);
        if (sp > C.SCRAPE_MIN_SPEED) {
          const k = (C.SCRAPE_DECEL * C.CAR_MASS * dt) / sp;
          car.body.applyImpulse({ x: -sv.x * k, y: 0, z: -sv.z * k }, true);
        }
      }
      // While touching a barrier, and for a moment after bouncing off one, help the car face along the road.
      const touching = Math.abs(this.carLateral[car.id]) > this.track.halfWidth - C.CAR_HALF_EXTENTS.x - C.SCRAPE_MARGIN;
      if (!tumbling && (touching || this.clock < this.wallAssistUntil[car.id])) this.straightenAtWall(car, input.steer);
      const v = car.body.linvel();
      this.preVel[car.id].x = v.x;
      this.preVel[car.id].z = v.z;
    }

    this.world.step();

    for (const car of this.cars) {
      const proj = this.track.project(car.position, this.carS[car.id]);
      this.carS[car.id] = proj.s;
      this.carLateral[car.id] = proj.lateral;
      this.sMap.set(car.id, proj.s);
    }

    if (!hold) {
      this.detectImpacts();
      this.detectNearMisses();
    }
    const driving = this.lastInputs.map((i) => i.throttle > 0 || i.brake > 0);
    for (const w of this.wrecks.update(this.carS, dt, this.race.phase === 'racing', driving)) {
      // A takedown is a wreck caused by a car that was drifting or in a shockwave when it hit.
      const hit = this.lastHitBy[w.carId];
      const credited = hit.takedown && this.clock - hit.at <= C.TAKEDOWN_CREDIT_TIME ? hit.by : null;
      if (credited !== null) this.nitros[credited].award(C.NITRO_TAKEDOWN_GAIN);
      this.events.onWreck?.(w.carId, credited);
    }
    this.race.update(this.sMap, dt);
  }

  /** Finds cars whose velocity changed sharply this step and tells the wreck manager. */
  private detectImpacts(): void {
    const n = this.cars.length;
    const dvs: number[] = [], dxs: number[] = [], dzs: number[] = [];
    const positions = this.cars.map((c) => { const t = c.body.translation(); return { x: t.x, y: t.y, z: t.z }; });
    const ghosts = this.cars.map((c) => c.isGhost);
    for (const car of this.cars) {
      const v = car.body.linvel();
      const pre = this.preVel[car.id];
      dxs.push(v.x - pre.x);
      dzs.push(v.z - pre.z);
      dvs.push(Math.hypot(v.x - pre.x, v.z - pre.z));
    }
    for (let id = 0; id < n; id++) {
      if (this.wrecks.stateOf(id) !== 'ok' || dvs[id] < C.IMPACT_MIN_DV) continue;
      const pre = this.preVel[id];
      const speed = Math.hypot(pre.x, pre.z);
      const headOn = speed > 1 ? -(pre.x * dxs[id] + pre.z * dzs[id]) / (speed * dvs[id]) : 0;
      const other = findOtherParty(id, dvs, positions, ghosts);
      let dv = dvs[id];
      if (other !== null) {
        const attackerMode = this.wasAttacking[other];
        const selfMode = this.wasAttacking[id];
        const takedown = Boolean(attackerMode) && !selfMode;
        if (takedown) {
          // The victim is shoved harder, in the direction it was already knocked.
          const mul = attackerMode === 'shockwave' ? C.TAKEDOWN_SHOCKWAVE_MUL : C.TAKEDOWN_DRIFT_MUL;
          const extra = (mul - 1) * C.CAR_MASS;
          this.cars[id].body.applyImpulse({ x: dxs[id] * extra, y: 0, z: dzs[id] * extra }, true);
          dv *= mul;
        } else if (selfMode && !attackerMode) {
          // The attacker rides out its own takedown.
          dv /= selfMode === 'shockwave' ? C.TAKEDOWN_SHOCKWAVE_MUL : C.TAKEDOWN_DRIFT_MUL;
        }
        this.lastHitBy[id] = { by: other, at: this.clock, takedown };
      }
      if (other === null && headOn < C.WALL_ASSIST_MAX_HEAD_ON && speed > C.SCRAPE_MIN_SPEED) {
        this.redirectAlongRoad(this.cars[id], speed);
        this.wallAssistUntil[id] = this.clock + C.WALL_ASSIST_TIME;
      }
      this.wrecks.reportImpact(id, other, dv, headOn);
      this.events.onImpact?.(id, dv);
    }
  }

  /** After a glancing barrier hit the car keeps most of its speed, pointed along the road. */
  private redirectAlongRoad(car: Car, speedBefore: number): void {
    const t = this.track.tangentAt(this.carS[car.id]);
    const v = car.body.linvel();
    const along = v.x * t.x + v.z * t.z;
    const dir = along >= 0 ? 1 : -1;
    const keep = Math.max(Math.abs(along), speedBefore * C.WALL_SPEED_KEPT);
    const flat = Math.hypot(t.x, t.z) || 1;
    // A small push back toward the middle of the road so the car comes off the barrier instead of grinding along it.
    const r = this.track.rightAt(this.carS[car.id]);
    const away = -Math.sign(this.carLateral[car.id]) * C.WALL_PUSH_OFF;
    car.body.setLinvel({
      x: (t.x / flat) * keep * dir + r.x * away,
      y: Math.min(v.y, 0),
      z: (t.z / flat) * keep * dir + r.z * away,
    }, true);
    // Take out the roll and pitch the impact put into the body.
    const w = car.body.angvel();
    car.body.setAngvel({ x: 0, y: w.y, z: 0 }, true);
  }

  /** A car rubbing a barrier is turned to face along the road so it can drive away. */
  private straightenAtWall(car: Car, steer: number): void {
    const t = this.track.tangentAt(this.carS[car.id]);
    const q = car.quaternion;
    const fx = 2 * (q.x * q.z + q.w * q.y), fz = 1 - 2 * (q.x * q.x + q.y * q.y); // car forward in plan view
    if (fx * t.x + fz * t.z <= 0) return; // facing backwards: leave it to the driver
    // Signed angle from the road direction to the car's nose; a positive yaw rate increases it.
    const error = Math.asin(Math.max(-1, Math.min(1, fx * t.z - fz * t.x)));
    // The assist gives way to the driver's own steering.
    const share = 1 - Math.min(1, Math.abs(steer));
    if (share <= 0) return;
    const w = car.body.angvel();
    const want = -error * C.WALL_STRAIGHTEN_RATE;
    car.body.setAngvel({ x: w.x, y: w.y + (want - w.y) * share, z: w.z }, true);
  }

  /** A close, fast pass earns the faster car some nitro. */
  private detectNearMisses(): void {
    const n = this.cars.length;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (this.wrecks.stateOf(i) !== 'ok' || this.wrecks.stateOf(j) !== 'ok') continue;
        if (Math.abs(this.track.delta(this.carS[i], this.carS[j])) > C.NEAR_MISS_ALONG) continue;
        const sideGap = Math.abs(this.carLateral[i] - this.carLateral[j]) - C.CAR_HALF_EXTENTS.x * 2;
        if (sideGap <= 0.05 || sideGap > C.NEAR_MISS_GAP) continue;
        const vi = this.cars[i].speed, vj = this.cars[j].speed;
        if (Math.abs(vi - vj) < C.NEAR_MISS_CLOSING) continue;
        const key = i * n + j;
        if (this.clock - (this.nearMissAt.get(key) ?? -Infinity) < C.NEAR_MISS_COOLDOWN) continue;
        if (this.clock - this.lastHitBy[i].at < C.NEAR_MISS_AFTER_HIT || this.clock - this.lastHitBy[j].at < C.NEAR_MISS_AFTER_HIT) continue;
        this.nearMissAt.set(key, this.clock);
        const faster = vi > vj ? i : j;
        this.nitros[faster].add(C.NITRO_NEAR_MISS_GAIN);
        this.events.onNearMiss?.(faster);
      }
    }
  }

  /** Frees the physics world. The simulation must not be used afterwards. */
  dispose(): void {
    this.world.free();
  }
}
