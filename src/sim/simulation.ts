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
    for (const o of others) o.s = this.carS[o.car.id];
    return driver.decide(car, this.carS[car.id], nitro, others, dt);
  }

  /** Advance one fixed step. playerInput drives car 0. */
  step(playerInput: CarInput): void {
    const dt = C.PHYSICS_STEP;
    const hold = this.race.holdCars;

    for (const car of this.cars) {
      const nitro = this.nitros[car.id];
      let input: CarInput = NO_INPUT;
      if (!hold) input = car.id === PLAYER_ID ? playerInput : this.botInput(car, dt);

      if (!hold) {
        if (input.shockwavePressed) nitro.pressShockwave();
        if (input.nitroPressed) nitro.pressNitro();
        nitro.add(nitroGainPerSecond(car) * dt);
        nitro.update(dt);
      }
      this.lastInputs[car.id] = input;
      car.applyInput(input, nitro.boost, dt);
      if (hold) {
        const v = car.body.linvel();
        car.body.setLinvel({ x: 0, y: Math.min(v.y, 0), z: 0 }, true);
      }
    }

    this.world.step();

    for (const car of this.cars) {
      const s = this.track.project(car.position, this.carS[car.id]).s;
      this.carS[car.id] = s;
      this.sMap.set(car.id, s);
    }
    this.race.update(this.sMap, dt);
  }
}
