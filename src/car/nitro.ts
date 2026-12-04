import type { Boost } from './car';
import * as C from '../config';

export type NitroMode = 'idle' | 'burn' | 'perfect' | 'shockwave';

const NO_BOOST: Boost = Object.freeze({ accelMul: 1, topSpeedMul: 1 });

/** The nitro bar and its three ways of being spent. Pure state, no physics. */
export class Nitro {
  /** 0..1 */
  level = 0;
  /** Scales everything passed to add(); catch-up may raise it. */
  fillMul = 1;
  private _mode: NitroMode = 'idle';
  /** Seconds since the current burn began; drives the perfect-nitro marker. */
  private sweepTime = Infinity;
  private shockwaveLeft = 0;
  /** Rewards earned during a shockwave, paid when it ends. */
  private owed = 0;

  get mode(): NitroMode {
    return this._mode;
  }

  get boost(): Boost {
    switch (this._mode) {
      case 'burn': return C.NITRO_BURN_BOOST;
      case 'perfect': return C.NITRO_PERFECT_BOOST;
      case 'shockwave': return C.NITRO_SHOCKWAVE_BOOST;
      default: return NO_BOOST;
    }
  }

  /** 0 (none) .. 1 (shockwave), for the camera and effects. */
  get intensity(): number {
    switch (this._mode) {
      case 'burn': return 0.4;
      case 'perfect': return 0.65;
      case 'shockwave': return 1;
      default: return 0;
    }
  }

  /** 0..1 marker position while the perfect window is open, else null. */
  get marker(): number | null {
    if (this._mode !== 'burn' || this.sweepTime >= C.NITRO_PERFECT_SWEEP) return null;
    return this.sweepTime / C.NITRO_PERFECT_SWEEP;
  }

  add(amount: number): void {
    if (this._mode === 'shockwave') return;
    this.level = Math.min(1, this.level + amount * this.fillMul);
  }

  /** A reward (such as a takedown) that is never lost: during a shockwave it is held and paid afterwards. */
  award(amount: number): void {
    if (this._mode === 'shockwave') this.owed += amount;
    else this.add(amount);
  }

  pressNitro(): void {
    if (this._mode === 'shockwave') return;
    if (this._mode === 'idle') {
      if (this.level > C.NITRO_MIN_TO_START) {
        this._mode = 'burn';
        this.sweepTime = 0;
      }
      return;
    }
    const m = this.marker;
    if (this._mode === 'burn' && m !== null && m >= C.NITRO_PERFECT_ZONE[0] && m <= C.NITRO_PERFECT_ZONE[1]) {
      this._mode = 'perfect';
    } else {
      this._mode = 'idle';
    }
    this.sweepTime = Infinity;
  }

  pressShockwave(): void {
    if (this._mode === 'shockwave' || this.level < C.NITRO_SHOCKWAVE_MIN) return;
    this._mode = 'shockwave';
    this.shockwaveLeft = C.NITRO_SHOCKWAVE_TIME;
    this.sweepTime = Infinity;
  }

  update(dt: number): void {
    switch (this._mode) {
      case 'idle':
        this.level = Math.min(1, this.level + C.NITRO_TRICKLE * dt);
        break;
      case 'burn':
      case 'perfect':
        this.sweepTime += dt;
        this.level -= C.NITRO_BURN_DRAIN * dt;
        if (this.level <= 1e-9) {
          this.level = 0;
          this._mode = 'idle';
        }
        break;
      case 'shockwave':
        this.shockwaveLeft -= dt;
        this.level = Math.max(0, this.shockwaveLeft / C.NITRO_SHOCKWAVE_TIME);
        if (this.shockwaveLeft <= 1e-9) {
          this.level = 0;
          this._mode = 'idle';
          this.add(this.owed);
          this.owed = 0;
        }
        break;
    }
  }

  reset(): void {
    this.level = 0;
    this._mode = 'idle';
    this.sweepTime = Infinity;
    this.shockwaveLeft = 0;
    this.owed = 0;
  }
}

/** Bar gained per second from how the car is being driven right now. */
export function nitroGainPerSecond(
  car: { speed: number; slipAngle: number; isDrifting: boolean; isAirborne: boolean },
): number {
  let gain = 0;
  if (car.isDrifting) {
    const angle = Math.min(1, Math.abs(car.slipAngle) / C.NITRO_DRIFT_FULL_SLIP);
    const speed = Math.min(1, Math.max(0, car.speed) / C.NITRO_DRIFT_FULL_SPEED);
    gain += C.NITRO_DRIFT_GAIN * angle * speed;
  }
  if (car.isAirborne) gain += C.NITRO_AIR_GAIN;
  return gain;
}
