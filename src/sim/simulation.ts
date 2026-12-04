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
  private readonly lastHitBy: { by: number; at: number }[] = [];
  private readonly nearMissAt = new Map<number, number>();
  private clock = 0;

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
      this.lastHitBy.push({ by: -1, at: -Infinity });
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
    for (const w of this.wrecks.update(this.carS, dt, this.race.phase === 'racing')) {
      let by = w.byCarId;
      const hit = this.lastHitBy[w.carId];
      if (by === null && this.clock - hit.at <= C.TAKEDOWN_CREDIT_TIME) by = hit.by;
      if (by !== null && by >= 0) this.nitros[by].add(C.NITRO_TAKEDOWN_GAIN);
      this.events.onWreck?.(w.carId, by);
    }
    this.race.update(this.sMap, dt);
  }

  /** Finds cars whose velocity changed sharply this step and tells the wreck manager. */
  private detectImpacts(): void {
    const hits: { id: number; dv: number; dx: number; dz: number; headOn: number; other: number | null }[] = [];
    for (const car of this.cars) {
      if (this.wrecks.stateOf(car.id) !== 'ok') continue;
      const v = car.body.linvel();
      const pre = this.preVel[car.id];
      const dx = v.x - pre.x, dz = v.z - pre.z;
      const dv = Math.hypot(dx, dz);
      if (dv < C.IMPACT_MIN_DV) continue;
      const speed = Math.hypot(pre.x, pre.z);
      const headOn = speed > 1 ? -(pre.x * dx + pre.z * dz) / (speed * dv) : 0;
      // The other party is the nearest car in touching distance; otherwise it was a barrier.
      let other: number | null = null, best = 5.6;
      const p = car.position.clone();
      for (const o of this.cars) {
        if (o === car || o.isGhost) continue;
        const d = o.position.distanceTo(p);
        if (d < best) { best = d; other = o.id; }
      }
      hits.push({ id: car.id, dv, dx, dz, headOn, other });
    }
    for (const h of hits) {
      let dv = h.dv;
      if (h.other !== null) {
        const attackerMode = this.wasAttacking[h.other];
        const selfMode = this.wasAttacking[h.id];
        if (attackerMode && !selfMode) {
          // Takedown: the victim is shoved harder, in the direction it was already knocked.
          const mul = attackerMode === 'shockwave' ? C.TAKEDOWN_SHOCKWAVE_MUL : C.TAKEDOWN_DRIFT_MUL;
          const extra = (mul - 1) * C.CAR_MASS;
          this.cars[h.id].body.applyImpulse({ x: h.dx * extra, y: 0, z: h.dz * extra }, true);
          dv *= mul;
        } else if (selfMode && !attackerMode) {
          dv /= selfMode === 'shockwave' ? C.TAKEDOWN_SHOCKWAVE_MUL : C.TAKEDOWN_DRIFT_MUL;
        }
        this.lastHitBy[h.id] = { by: h.other, at: this.clock };
      }
      this.wrecks.reportImpact(h.id, h.other, dv, h.headOn);
      this.events.onImpact?.(h.id, dv);
    }
  }

  /** A close, fast pass earns the faster car some nitro. */
  private detectNearMisses(): void {
    const n = this.cars.length;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (this.wrecks.stateOf(i) !== 'ok' || this.wrecks.stateOf(j) !== 'ok') continue;
        if (Math.abs(this.track.delta(this.carS[i], this.carS[j])) > 3) continue;
        const sideGap = Math.abs(this.carLateral[i] - this.carLateral[j]) - C.CAR_HALF_EXTENTS.x * 2;
        if (sideGap <= 0.05 || sideGap > C.NEAR_MISS_GAP) continue;
        const vi = this.cars[i].speed, vj = this.cars[j].speed;
        if (Math.abs(vi - vj) < C.NEAR_MISS_CLOSING) continue;
        const key = i * n + j;
        if (this.clock - (this.nearMissAt.get(key) ?? -Infinity) < C.NEAR_MISS_COOLDOWN) continue;
        if (this.clock - this.lastHitBy[i].at < 0.5 || this.clock - this.lastHitBy[j].at < 0.5) continue;
        this.nearMissAt.set(key, this.clock);
        const faster = vi > vj ? i : j;
        this.nitros[faster].add(C.NITRO_NEAR_MISS_GAIN);
        this.events.onNearMiss?.(faster);
      }
    }
  }
}
