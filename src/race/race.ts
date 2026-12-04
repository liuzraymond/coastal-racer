import type { Track } from '../track/track';
import * as C from '../config';

export type RacePhase = 'countdown' | 'racing' | 'finished';

export interface Standing {
  carId: number;
  /** 1-based place in the race. */
  position: number;
  /** Lap the car is on, 1..laps. */
  lap: number;
  /** Metres driven since first crossing the line; negative on the grid. */
  progress: number;
  finished: boolean;
  finishTime: number | null;
  bestLap: number | null;
  currentLapTime: number;
  wrongWay: boolean;
}

interface Entry {
  id: number;
  prevS: number | null;
  /** Times the car has legitimately crossed the line going forward. */
  crossings: number;
  /** Checkpoints passed in order since the last counted crossing. */
  checkpoints: number;
  progress: number;
  lapStart: number;
  bestLap: number | null;
  finishTime: number | null;
  backwardsFor: number;
}

/** Laps, checkpoints, timing and ranking. Knows nothing about physics. */
export class Race {
  private _phase: RacePhase = 'countdown';
  private _countdown = C.RACE_COUNTDOWN;
  private _time = 0;
  private readonly entries: Entry[];
  private readonly byId = new Map<number, Entry>();
  private readonly checkpointS: number[];
  private ranked: Standing[] = [];

  constructor(
    private readonly track: Track,
    carIds: number[],
    readonly laps: number = C.RACE_LAPS,
    private readonly playerId: number = carIds[0],
  ) {
    this.entries = carIds.map((id) => ({
      id, prevS: null, crossings: 0, checkpoints: 0, progress: 0,
      lapStart: 0, bestLap: null, finishTime: null, backwardsFor: 0,
    }));
    for (const e of this.entries) this.byId.set(e.id, e);
    const n = C.RACE_CHECKPOINTS;
    this.checkpointS = Array.from({ length: n }, (_, k) => ((k + 1) * track.length) / (n + 1));
    this.rank();
  }

  get phase(): RacePhase { return this._phase; }
  /** Seconds left before the green light. */
  get countdown(): number { return Math.max(0, this._countdown); }
  /** Seconds since the green light. */
  get time(): number { return this._time; }
  /** True during the countdown: cars must be held still. */
  get holdCars(): boolean { return this._phase === 'countdown'; }

  /** Call once per physics step with each car's position along the track. */
  update(carS: Map<number, number>, dt: number): void {
    const L = this.track.length;
    if (this._phase === 'finished') return;

    for (const e of this.entries) {
      const s = carS.get(e.id);
      if (s === undefined) continue;
      if (e.prevS === null) {
        // Cars line up behind the line, so their starting progress is negative.
        e.prevS = s;
        e.progress = s > L / 2 ? s - L : s;
        if (s <= L / 2) e.crossings = 1;
      }
    }

    if (this._phase === 'countdown') {
      this._countdown -= dt;
      if (this._countdown <= 1e-9) this._phase = 'racing';
      for (const e of this.entries) e.prevS = carS.get(e.id) ?? e.prevS;
      this.rank();
      return;
    }

    const timeBefore = this._time;
    this._time += dt;

    for (const e of this.entries) {
      const s = carS.get(e.id);
      if (s === undefined || e.prevS === null || e.finishTime !== null) continue;
      const prev = e.prevS;
      const delta = this.track.delta(prev, s);
      e.prevS = s;
      if (Math.abs(delta) > C.TELEPORT_DISTANCE) continue;

      if (delta < -0.01) e.backwardsFor += dt;
      else if (delta > 0.01) e.backwardsFor = 0;

      e.progress += delta;

      if (delta > 0) {
        const next = this.checkpointS[e.checkpoints];
        if (next !== undefined && prev < next && s >= next) e.checkpoints++;

        const crossedLine = s < prev;
        if (crossedLine && (e.crossings === 0 || e.checkpoints === C.RACE_CHECKPOINTS)) {
          // Interpolate the moment of crossing inside this step.
          const crossTime = timeBefore + dt * (1 - s / delta);
          if (e.crossings > 0) {
            const lapTime = crossTime - e.lapStart;
            e.bestLap = e.bestLap === null ? lapTime : Math.min(e.bestLap, lapTime);
          }
          e.crossings++;
          e.checkpoints = 0;
          e.lapStart = crossTime;
          e.progress = (e.crossings - 1) * L + s;
          if (e.crossings > this.laps) e.finishTime = crossTime;
        }
      }
      // A car cannot be ranked beyond a line it has not legitimately crossed.
      e.progress = Math.min(e.progress, e.crossings * L);
    }

    if (this.byId.get(this.playerId)?.finishTime != null) {
      this._phase = 'finished';
      this._time = this.byId.get(this.playerId)!.finishTime!;
    }
    this.rank();
  }

  private rank(): void {
    const order = [...this.entries].sort((a, b) => {
      if (a.finishTime !== null && b.finishTime !== null) return a.finishTime - b.finishTime || a.id - b.id;
      if (a.finishTime !== null) return -1;
      if (b.finishTime !== null) return 1;
      return b.progress - a.progress || a.id - b.id;
    });
    this.ranked = order.map((e, i) => ({
      carId: e.id,
      position: i + 1,
      lap: Math.min(this.laps, Math.max(1, e.crossings)),
      progress: e.progress,
      finished: e.finishTime !== null,
      finishTime: e.finishTime,
      bestLap: e.bestLap,
      currentLapTime: e.finishTime !== null ? 0 : Math.max(0, this._time - e.lapStart),
      wrongWay: e.backwardsFor >= C.WRONG_WAY_TIME,
    }));
  }

  /** Sorted by position. */
  standings(): Standing[] {
    return this.ranked;
  }

  standingOf(carId: number): Standing {
    const st = this.ranked.find((x) => x.carId === carId);
    if (!st) throw new Error(`No car ${carId} in this race`);
    return st;
  }
}
