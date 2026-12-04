import type { Car } from '../car/car';
import type { Track } from '../track/track';
import * as C from '../config';

export type WreckState = 'ok' | 'tumbling' | 'ghost';

interface Entry {
  state: WreckState;
  timer: number;
  upsideDownFor: number;
  stuckFor: number;
  stuckRefS: number | null;
  pending: { byCarId: number | null } | null;
  wreckCount: number;
}

/** Decides when a car is wrecked, lets it tumble, then puts it back on the road. */
export class WreckManager {
  private readonly entries: Entry[];

  constructor(private readonly track: Track, private readonly cars: Car[]) {
    this.entries = cars.map(() => ({
      state: 'ok', timer: 0, upsideDownFor: 0, stuckFor: 0, stuckRefS: null, pending: null, wreckCount: 0,
    }));
  }

  stateOf(carId: number): WreckState {
    return this.entries[carId].state;
  }

  wreckCount(carId: number): number {
    return this.entries[carId].wreckCount;
  }

  /**
   * Report a sudden impact. otherCarId null means a barrier.
   * headOnFactor is the cosine between the car's travel and the direction it was stopped from.
   */
  reportImpact(carId: number, otherCarId: number | null, deltaV: number, headOnFactor: number): void {
    const e = this.entries[carId];
    if (e.state !== 'ok' || e.pending) return;
    const wrecks = otherCarId !== null
      ? deltaV >= C.WRECK_DV_CAR
      : deltaV >= C.WRECK_DV_WALL && headOnFactor >= C.WRECK_WALL_HEAD_ON;
    if (wrecks) e.pending = { byCarId: otherCarId };
  }

  /**
   * Call once per step. Returns the cars wrecked on this step and who caused it.
   * driving[id] says whether that car has throttle or brake applied; omit to treat all as driving.
   */
  update(carS: number[], dt: number, racing: boolean, driving?: boolean[]): { carId: number; byCarId: number | null }[] {
    const wrecked: { carId: number; byCarId: number | null }[] = [];
    for (const car of this.cars) {
      const e = this.entries[car.id];
      const s = carS[car.id];

      if (e.state === 'ok') {
        e.upsideDownFor = car.isUpsideDown ? e.upsideDownFor + dt : 0;
        // Only a car that is trying to move can be stuck; one left parked is its driver's choice.
        if (racing && (driving === undefined || driving[car.id])) {
          if (e.stuckRefS === null || Math.abs(this.track.delta(e.stuckRefS, s)) > C.WRECK_STUCK_DISTANCE) {
            e.stuckRefS = s;
            e.stuckFor = 0;
          } else {
            e.stuckFor += dt;
          }
        } else {
          e.stuckRefS = null;
          e.stuckFor = 0;
        }
        let cause = e.pending;
        if (!cause && e.upsideDownFor >= C.WRECK_UPSIDE_DOWN_TIME) cause = { byCarId: null };
        if (!cause && e.stuckFor >= C.WRECK_STUCK_TIME) cause = { byCarId: null };
        if (cause) {
          this.beginTumble(car, e);
          wrecked.push({ carId: car.id, byCarId: cause.byCarId });
        }
        e.pending = null;
        continue;
      }

      e.pending = null;
      e.timer -= dt;
      if (e.state === 'tumbling' && e.timer <= 0) {
        car.assistsEnabled = true;
        car.placeAt(this.findRespawnS(car.id, carS), 0, C.RESPAWN_SPEED);
        car.setGhost(true);
        e.state = 'ghost';
        e.timer = C.RESPAWN_GHOST_TIME;
      } else if (e.state === 'ghost' && e.timer <= 0 && this.isClear(car)) {
        car.setGhost(false);
        e.state = 'ok';
        e.upsideDownFor = 0;
        e.stuckFor = 0;
        e.stuckRefS = null;
      }
    }
    return wrecked;
  }

  private beginTumble(car: Car, e: Entry): void {
    e.state = 'tumbling';
    e.timer = C.WRECK_TUMBLE_TIME;
    e.wreckCount++;
    car.assistsEnabled = false;
    // A spin and a small hop so the wreck reads as one, whatever caused it.
    const dir = (car.id + e.wreckCount) % 2 === 0 ? 1 : -1;
    const w = car.body.angvel();
    car.body.setAngvel({ x: w.x, y: w.y + dir * C.WRECK_TUMBLE_SPIN, z: w.z + dir * C.WRECK_TUMBLE_SPIN * 0.6 }, true);
    const v = car.body.linvel();
    car.body.setLinvel({ x: v.x * 0.7, y: v.y + C.WRECK_TUMBLE_POP, z: v.z * 0.7 }, true);
  }

  private isClear(car: Car): boolean {
    const p = car.position.clone();
    return this.cars.every((o) => o === car || o.position.distanceTo(p) > C.GHOST_CLEAR_DISTANCE);
  }

  /** A point just behind the wreck, moved further back until no other car is close. */
  findRespawnS(carId: number, carS: number[]): number {
    let s = carS[carId] - C.RESPAWN_BACK;
    for (let tries = 0; tries < 12; tries++) {
      const blocked = carS.some((other, id) =>
        id !== carId && Math.abs(this.track.delta(s, other)) < C.RESPAWN_CLEARANCE);
      if (!blocked) break;
      s -= C.RESPAWN_CLEARANCE;
    }
    return ((s % this.track.length) + this.track.length) % this.track.length;
  }
}
