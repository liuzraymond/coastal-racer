import { Vector3 } from 'three';
import type { Car } from '../car/car';
import type { CarInput } from '../car/carInput';
import type { Nitro } from '../car/nitro';
import type { Track } from '../track/track';
import * as C from '../config';
import type { RacingLine } from './racingLine';
import type { BotSkill } from './skill';

/** Small seeded random generator so races replay identically. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface OtherCar {
  car: Car;
  s: number;
  /** True while the car is a tumbling wreck: an obstacle whatever its speed. */
  wrecked?: boolean;
  isPlayer?: boolean;
}

const quantize = (v: number, step: number) => Math.round(v / step) * step;

/** Drives a car through the same inputs a player has. */
export class BotDriver {
  private readonly random: () => number;
  private readonly target = new Vector3();
  private readonly toTarget = new Vector3();
  private readonly fwd = new Vector3();
  private readonly left = new Vector3();
  private noise = 0;
  private nitroTimer = 0;
  private lateBrakeFor = 0;
  private wasBraking = false;
  /** Extra sideways offset used to pass or avoid another car. */
  avoidOffset = 0;
  private avoidTarget = 0;
  private avoidHold = 0;
  private ramFor = 0;

  constructor(
    private readonly track: Track,
    private readonly line: RacingLine,
    private skill: BotSkill,
    seed: number,
  ) {
    this.random = mulberry32(seed);
  }

  setSkill(skill: BotSkill): void {
    this.skill = skill;
  }

  decide(self: Car, selfS: number, nitro: Nitro, others: OtherCar[], dt: number): CarInput {
    const speed = self.speed;
    const absSpeed = Math.abs(speed);
    const pos = self.position;
    const myLateral = this.track.project(pos, selfS).lateral;

    this.planAvoidance(self, selfS, myLateral, others, nitro, dt);

    // --- steering: pure pursuit toward a point ahead on the line ---
    const look = C.BOT_LOOKAHEAD_BASE + C.BOT_LOOKAHEAD_PER_SPEED * absSpeed;
    this.line.pointAt(selfS + look, this.avoidOffset, this.target);
    this.toTarget.subVectors(this.target, pos);
    const q = self.quaternion;
    this.fwd.set(0, 0, 1).applyQuaternion(q);
    this.left.set(1, 0, 0).applyQuaternion(q);
    // Aim relative to the direction of travel, not the nose: in a drift they differ.
    const v = self.body.linvel();
    const planarSpeed = Math.hypot(v.x, v.z);
    if (planarSpeed > 8 && speed > 0) {
      this.fwd.set(v.x / planarSpeed, 0, v.z / planarSpeed);
      this.left.set(this.fwd.z, 0, -this.fwd.x);
    }
    const ahead = this.toTarget.dot(this.fwd);
    const side = -this.toTarget.dot(this.left); // positive = target is to the right
    this.noise += (this.random() - 0.5) * 0.3 - this.noise * 0.05;
    const bearing = Math.atan2(side, Math.max(0.1, ahead)) + this.noise * this.skill.steerNoise * 4;
    const dist = Math.max(1, Math.hypot(ahead, side));
    const wanted = Math.atan((C.CAR_WHEELBASE * 2 * Math.sin(bearing)) / dist);
    const limit = Math.min(C.STEER_MAX, Math.atan((C.CAR_WHEELBASE * C.STEER_LATERAL_ACCEL) / Math.max(1, speed * speed)));
    let steer = Math.max(-1, Math.min(1, wanted / limit));

    // --- speed ---
    const lateral = quantize(C.BOT_LATERAL_ACCEL * this.skill.cornerGrip * this.skill.cornerGrip, 0.25);
    const decel = quantize(C.BOT_BRAKE_DECEL / this.skill.brakeMargin, 0.5);
    const cap = C.CAR_TOP_SPEED * 1.5;
    const targetSpeed = Math.min(this.followSpeed, this.line.speedAt(selfS + 2 + absSpeed * 0.1, lateral, cap, decel));
    let throttle = 0, brake = 0;
    const needsBrake = speed > targetSpeed + 1;
    if (needsBrake && !this.wasBraking) {
      // Arriving at a braking point: sometimes get it wrong and brake late.
      if (this.random() < this.skill.mistakesPerLap / C.BOT_CORNERS_PER_LAP) this.lateBrakeFor = C.BOT_MISTAKE_DELAY;
    }
    this.wasBraking = needsBrake;
    if (this.lateBrakeFor > 0) this.lateBrakeFor -= dt;
    if (needsBrake && this.lateBrakeFor <= 0) {
      brake = Math.max(0.35, Math.min(1, (speed - targetSpeed) / 6));
    } else {
      throttle = Math.max(0, Math.min(1, (targetSpeed - speed) / 2 + 0.5));
    }
    // Stuck against something: back out.
    if (absSpeed < 1 && this.stuckFor > 1.2) { brake = 1; throttle = 0; steer = -steer; }
    this.stuckFor = absSpeed < 1.5 ? this.stuckFor + dt : 0;
    if (this.stuckFor > 2.6) this.stuckFor = 0;

    // --- drift in tight corners, which is how bots earn nitro ---
    const tight = Math.abs(this.track.curvatureAt(selfS + 6)) > C.BOT_DRIFT_CURVATURE;
    // Start a drift on a firm steering input; keep it until the corner opens or the wheel is nearly straight.
    const steerNeeded = this.drifting ? 0.06 : 0.3;
    this.drifting = tight && absSpeed > C.BOT_DRIFT_MIN_SPEED && Math.abs(steer) > steerNeeded &&
      Math.abs(this.avoidOffset) < 0.3 && brake === 0;
    const drift = this.drifting;

    // --- nitro ---
    let nitroPressed = false, shockwavePressed = false;
    this.nitroTimer -= dt;
    if (this.nitroTimer <= 0 && nitro.mode === 'idle' && nitro.level >= C.BOT_NITRO_MIN_LEVEL && !needsBrake) {
      this.nitroTimer = 1;
      let clear = true;
      for (let d = 10; d <= C.BOT_NITRO_LOOK; d += 20) {
        if (this.line.speedAt(selfS + d, lateral, cap, decel) < speed + 5) { clear = false; break; }
      }
      if (clear && this.random() < this.skill.nitroUse) {
        if (nitro.level >= C.NITRO_SHOCKWAVE_MIN) shockwavePressed = true;
        else nitroPressed = true;
      }
    }

    if (this.ramFor > 0) {
      this.ramFor -= dt;
      steer = this.ramSteer;
    }

    return { throttle, brake, steer, drift, nitroPressed, shockwavePressed };
  }

  private stuckFor = 0;
  private drifting = false;
  private ramSteer = 0;

  /**
   * Chooses a sideways offset to pass slower cars and steer round wrecks,
   * and a speed cap when there is no way past.
   */
  private planAvoidance(self: Car, selfS: number, myLateral: number, others: OtherCar[], nitro: Nitro, dt: number): void {
    const speed = self.speed;
    if (this.ramCooldown > 0) this.ramCooldown -= dt;
    const edge = this.track.halfWidth - C.AVOID_EDGE_MARGIN;
    this.followSpeed = Infinity;
    let blocker: { lateral: number; ds: number; speed: number } | null = null;

    for (const o of others) {
      const ds = this.track.delta(selfS, o.s);
      if (ds < -6 || ds > C.AVOID_RANGE_MAX) continue;
      const theirLateral = this.track.project(o.car.position, o.s).lateral;
      const theirSpeed = o.wrecked ? 0 : Math.max(0, o.car.speed);
      const gapNow = Math.abs(theirLateral - myLateral);

      if (Math.abs(ds) < 5.5) {
        // Alongside: hold my side of the road rather than turning in on them.
        if (gapNow < C.AVOID_PASS_GAP) {
          const away = Math.sign(myLateral - theirLateral) || 1;
          const want = Math.max(-edge, Math.min(edge, theirLateral + away * C.AVOID_PASS_GAP));
          this.avoidTarget = want - this.line.offsetAt(selfS);
          this.avoidHold = C.AVOID_HOLD;
        }
        if (!o.car.isGhost && o.isPlayer && this.skill.aggression > C.RAM_AGGRESSION && this.ramFor <= 0 && this.ramCooldown <= 0 &&
            Math.abs(ds) < 3 && gapNow > 2 && gapNow < 4 && (self.isDrifting || nitro.mode !== 'idle')) {
          this.ramFor = C.RAM_TIME;
          this.ramCooldown = C.RAM_COOLDOWN;
          this.ramSteer = Math.sign(theirLateral - myLateral) * 0.6;
        }
        continue;
      }
      if (ds <= 0) continue;

      const closing = speed - theirSpeed;
      const slow = o.wrecked || theirSpeed < 6;
      if (!slow && closing < C.AVOID_MIN_CLOSING) continue;
      const range = Math.min(C.AVOID_RANGE_MAX, C.AVOID_RANGE_BASE + Math.max(0, closing) * C.AVOID_RANGE_PER_CLOSING);
      if (ds > range) continue;
      const myPathLateral = this.line.offsetAt(o.s) + this.avoidOffset;
      const wouldTouch = Math.abs(theirLateral - myPathLateral) < C.AVOID_CAR_WIDTH ||
        Math.abs(theirLateral - myLateral) < C.AVOID_CAR_WIDTH;
      if (!wouldTouch) continue;
      if (!blocker || ds < blocker.ds) blocker = { lateral: theirLateral, ds, speed: theirSpeed };
    }

    if (blocker) {
      const roomRight = edge - blocker.lateral - C.AVOID_CAR_WIDTH / 2;
      const roomLeft = blocker.lateral + edge - C.AVOID_CAR_WIDTH / 2;
      // Prefer the side I am already on if it has room; otherwise the wider side.
      let side = Math.sign(myLateral - blocker.lateral) || (roomRight >= roomLeft ? 1 : -1);
      const roomOnSide = side > 0 ? roomRight : roomLeft;
      if (roomOnSide < C.AVOID_MIN_ROOM) side = roomRight >= roomLeft ? 1 : -1;
      const room = side > 0 ? roomRight : roomLeft;
      if (room >= C.AVOID_MIN_ROOM) {
        const want = Math.max(-edge, Math.min(edge, blocker.lateral + side * C.AVOID_PASS_GAP));
        this.avoidTarget = want - this.line.offsetAt(selfS + blocker.ds);
        this.avoidHold = C.AVOID_HOLD;
      }
      // Until I am actually clear of them sideways, do not drive into their back.
      if (Math.abs(blocker.lateral - myLateral) < C.AVOID_CAR_WIDTH && blocker.ds < 6 + Math.max(0, speed - blocker.speed) * 0.6) {
        this.followSpeed = blocker.speed + 0.5;
      }
    }

    if (this.avoidHold > 0) this.avoidHold -= dt;
    else this.avoidTarget = 0;
    const rate = C.AVOID_SHIFT_RATE * dt;
    this.avoidOffset += Math.max(-rate, Math.min(rate, this.avoidTarget - this.avoidOffset));
    if (Math.abs(this.avoidOffset) < 1e-3 && this.avoidTarget === 0) this.avoidOffset = 0;
  }

  private followSpeed = Infinity;
  private ramCooldown = 0;
}
