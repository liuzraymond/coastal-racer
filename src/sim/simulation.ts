import type RAPIER from '@dimforge/rapier3d-compat';
import { Car } from '../car/car';
import { NO_INPUT, type CarInput } from '../car/carInput';
import { Nitro, nitroGainPerSecond } from '../car/nitro';
import * as C from '../config';
import { createWorld, initPhysics, type PhysicsWorld } from '../physics/world';
import { Race } from '../race/race';
import { Track } from '../track/track';
import { COASTAL_CIRCUIT } from '../track/trackData';

export type Difficulty = 'easy' | 'medium' | 'hard';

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
  private readonly sMap = new Map<number, number>();

  static async create(difficulty: Difficulty, events: SimEvents = {}): Promise<Simulation> {
    await initPhysics();
    return new Simulation(difficulty, events);
  }

  private constructor(readonly difficulty: Difficulty, protected readonly events: SimEvents) {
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
  }

  /** Advance one fixed step. playerInput drives car 0. */
  step(playerInput: CarInput): void {
    const dt = C.PHYSICS_STEP;
    const hold = this.race.holdCars;

    for (const car of this.cars) {
      const nitro = this.nitros[car.id];
      let input: CarInput = car.id === PLAYER_ID ? playerInput : NO_INPUT;
      if (hold) input = NO_INPUT;

      if (!hold) {
        if (input.shockwavePressed) nitro.pressShockwave();
        if (input.nitroPressed) nitro.pressNitro();
        nitro.add(nitroGainPerSecond(car) * dt);
        nitro.update(dt);
      }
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
