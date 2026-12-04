import RAPIER from '@dimforge/rapier3d-compat';
import { Matrix4, Quaternion, Vector3 } from 'three';
import type { Track } from '../track/track';
import { GROUP_CAR, GROUP_GHOST, GROUP_TRACK, groups } from '../physics/world';
import type { CarInput } from './carInput';
import * as C from '../config';

export type { CarInput } from './carInput';
export { NO_INPUT } from './carInput';

export interface Boost {
  accelMul: number;
  topSpeedMul: number;
}

const WORLD_UP = new Vector3(0, 1, 0);
const WHEEL_RAY_GROUPS = groups(0xffff, GROUP_TRACK);
const FRONT = [0, 1];

/**
 * One car: a rigid body on four ray-cast wheels. The wheels give suspension and
 * side grip; drive, braking, drift and stability assists are applied by this class.
 * Chassis axes: +z forward, +y up, -x right.
 */
export class Car {
  readonly body: RAPIER.RigidBody;
  /** 1 by default; catch-up may raise it to at most 1.05. */
  enginePowerMul = 1;
  /** Stability assists; switched off while a wreck tumbles. */
  assistsEnabled = true;

  private readonly collider: RAPIER.Collider;
  private readonly vehicle: RAPIER.DynamicRayCastVehicleController;
  private steerAngle = 0;
  private driftBlend = 0;
  private ghost = false;

  private readonly _position = new Vector3();
  private readonly _quaternion = new Quaternion();
  private readonly fwd = new Vector3();
  private readonly rgt = new Vector3();
  private readonly upv = new Vector3();
  private readonly vel = new Vector3();
  private readonly tmp = new Vector3();
  private readonly scratch = new Vector3();
  private readonly scratch2 = new Vector3();

  constructor(
    private readonly world: RAPIER.World,
    private readonly track: Track,
    readonly id: number,
  ) {
    this.body = world.createRigidBody(
      // Soft CCD: contacts are predicted ahead of fast bodies. Hard CCD on both cars of a
      // pair made them pass through each other, and with none at all a fast car slides under.
      RAPIER.RigidBodyDesc.dynamic().setSoftCcdPrediction(C.CAR_CCD_PREDICTION).setCanSleep(false),
    );
    const h = C.CAR_HALF_EXTENTS;
    const m = C.CAR_MASS;
    const inertia = {
      x: (m / 3) * (h.y * h.y + h.z * h.z) * C.CAR_INERTIA_SCALE,
      y: (m / 3) * (h.x * h.x + h.z * h.z),
      z: (m / 3) * (h.x * h.x + h.y * h.y) * C.CAR_INERTIA_SCALE * 2,
    };
    this.collider = world.createCollider(
      RAPIER.ColliderDesc.roundCuboid(h.x - C.CAR_CORNER_RADIUS, h.y - C.CAR_CORNER_RADIUS, h.z - C.CAR_CORNER_RADIUS, C.CAR_CORNER_RADIUS)
        .setMassProperties(m, { x: 0, y: -C.CAR_COM_DROP, z: 0 }, inertia, { x: 0, y: 0, z: 0, w: 1 })
        .setFriction(C.CAR_CHASSIS_FRICTION)
        .setRestitution(C.CAR_CHASSIS_RESTITUTION)
        .setCollisionGroups(groups(GROUP_CAR, GROUP_TRACK | GROUP_CAR))
        .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(C.CAR_MASS * 2),
      this.body,
    );

    this.vehicle = world.createVehicleController(this.body);
    const down = { x: 0, y: -1, z: 0 };
    const axle = { x: -1, y: 0, z: 0 };
    const mounts = [
      { x: C.WHEEL_HALF_TRACK, z: C.WHEEL_AXLE_Z },   // front left
      { x: -C.WHEEL_HALF_TRACK, z: C.WHEEL_AXLE_Z },  // front right
      { x: C.WHEEL_HALF_TRACK, z: -C.WHEEL_AXLE_Z },  // rear left
      { x: -C.WHEEL_HALF_TRACK, z: -C.WHEEL_AXLE_Z }, // rear right
    ];
    mounts.forEach((mt, i) => {
      this.vehicle.addWheel({ x: mt.x, y: C.WHEEL_MOUNT_Y, z: mt.z }, down, axle, C.SUSPENSION_REST, C.WHEEL_RADIUS);
      this.vehicle.setWheelSuspensionStiffness(i, C.SUSPENSION_STIFFNESS);
      this.vehicle.setWheelSuspensionCompression(i, C.SUSPENSION_COMPRESSION);
      this.vehicle.setWheelSuspensionRelaxation(i, C.SUSPENSION_RELAXATION);
      this.vehicle.setWheelMaxSuspensionTravel(i, C.SUSPENSION_TRAVEL);
      this.vehicle.setWheelMaxSuspensionForce(i, C.SUSPENSION_MAX_FORCE);
      this.vehicle.setWheelFrictionSlip(i, C.WHEEL_FRICTION_SLIP);
      this.vehicle.setWheelSideFrictionStiffness(i, C.WHEEL_SIDE_STIFFNESS);
    });
  }

  // --- state ---------------------------------------------------------------

  get position(): Vector3 {
    const t = this.body.translation();
    return this._position.set(t.x, t.y, t.z);
  }

  get quaternion(): Quaternion {
    const r = this.body.rotation();
    return this._quaternion.set(r.x, r.y, r.z, r.w);
  }

  private readAxes(): void {
    const q = this.quaternion;
    this.fwd.set(0, 0, 1).applyQuaternion(q);
    this.rgt.set(-1, 0, 0).applyQuaternion(q);
    this.upv.set(0, 1, 0).applyQuaternion(q);
    const v = this.body.linvel();
    this.vel.set(v.x, v.y, v.z);
  }

  /** m/s along the car's forward axis. */
  get speed(): number {
    this.readAxes();
    return this.vel.dot(this.fwd);
  }

  /** Radians between where the car points and where it is going; positive = sliding to its right. */
  get slipAngle(): number {
    this.readAxes();
    const f = this.vel.dot(this.fwd);
    if (Math.abs(f) < 3) return 0;
    return Math.atan2(this.vel.dot(this.rgt), Math.abs(f));
  }

  get isDrifting(): boolean {
    return this.driftBlend > 0.5 && Math.abs(this.slipAngle) > C.DRIFT_MIN_SLIP;
  }

  get wheelsOnGround(): number {
    let n = 0;
    for (let i = 0; i < 4; i++) if (this.vehicle.wheelIsInContact(i)) n++;
    return n;
  }

  get isAirborne(): boolean {
    return this.wheelsOnGround === 0;
  }

  get isUpsideDown(): boolean {
    this.readAxes();
    return this.upv.y < C.UPSIDE_DOWN_UP_Y;
  }

  /** Front wheel steering angle in radians, for drawing the wheels. Positive = right. */
  get steering(): number {
    return this.steerAngle;
  }

  /** Suspension length of wheel i (0 FL, 1 FR, 2 RL, 3 RR), for drawing the wheels. */
  suspensionLength(i: number): number {
    return this.vehicle.wheelSuspensionLength(i) ?? C.SUSPENSION_REST;
  }

  // --- placement -----------------------------------------------------------

  teleport(position: Vector3, rotation: Quaternion, speed: number): void {
    this.body.setTranslation(position, true);
    this.body.setRotation(rotation, true);
    const f = this.tmp.set(0, 0, 1).applyQuaternion(rotation).multiplyScalar(speed);
    this.body.setLinvel(f, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.steerAngle = 0;
    this.driftBlend = 0;
  }

  /** Puts the car on the road at arc length s, `lateral` metres right of centre. */
  placeAt(s: number, lateral: number, speed: number): void {
    const t = this.track.tangentAt(s), r = this.track.rightAt(s), u = this.track.upAt(s);
    const p = this.track.pointAt(s).addScaledVector(r, lateral).addScaledVector(u, C.CAR_SPAWN_HEIGHT);
    // Chassis +x is the car's left.
    const basis = new Matrix4().makeBasis(r.clone().negate(), u, t);
    this.teleport(p, new Quaternion().setFromRotationMatrix(basis), speed);
  }

  /** Ghost cars collide with the track only. */
  setGhost(on: boolean): void {
    if (on === this.ghost) return;
    this.ghost = on;
    this.collider.setCollisionGroups(
      on ? groups(GROUP_GHOST, GROUP_TRACK) : groups(GROUP_CAR, GROUP_TRACK | GROUP_CAR),
    );
  }

  get isGhost(): boolean {
    return this.ghost;
  }

  // --- per-step control ------------------------------------------------------

  /** Call once per physics step, before world.step(). */
  applyInput(input: CarInput, boost: Boost, dt: number): void {
    this.readAxes();
    const m = C.CAR_MASS;
    const grounded = this.wheelsOnGround;
    const speed = this.vel.dot(this.fwd);
    const absSpeed = Math.abs(speed);
    const topSpeed = C.CAR_TOP_SPEED * boost.topSpeedMul;

    // Drift blend: 1 while drifting, easing back to 0 after release.
    const wantsDrift = input.drift && absSpeed > C.DRIFT_MIN_SPEED && grounded >= 2 &&
      (Math.abs(input.steer) > 0.1 || this.driftBlend > 0.5);
    if (wantsDrift) this.driftBlend = Math.min(1, this.driftBlend + dt / C.DRIFT_ENGAGE_TIME);
    else this.driftBlend = Math.max(0, this.driftBlend - dt / C.DRIFT_RECOVER_TIME);
    const d = this.driftBlend;

    // Steering: limited so the corner it asks for stays within the grip budget.
    const gripLimit = Math.atan((C.CAR_WHEELBASE * C.STEER_LATERAL_ACCEL) / Math.max(1, speed * speed));
    const limit = Math.min(C.STEER_MAX, gripLimit);
    const target = input.steer * limit;
    const rate = (Math.abs(target) < Math.abs(this.steerAngle) ? C.STEER_RETURN_RATE : C.STEER_RATE) * dt;
    this.steerAngle += Math.max(-rate, Math.min(rate, target - this.steerAngle));
    this.steerAngle = Math.max(-limit, Math.min(limit, this.steerAngle));
    // The controller's positive steering turns toward chassis +x (left), so negate.
    for (const i of FRONT) this.vehicle.setWheelSteering(i, -this.steerAngle);

    // In a drift the tyres let go and the slide is steered by this class instead (see below).
    const tyreGrip = C.WHEEL_FRICTION_SLIP + (C.DRIFT_TYRE_FRICTION_SLIP - C.WHEEL_FRICTION_SLIP) * d;
    for (let i = 0; i < 4; i++) this.vehicle.setWheelFrictionSlip(i, tyreGrip);

    // Drive and braking act on the body directly, along the car's heading in the road plane.
    if (grounded >= 2) {
      let accel = 0;
      if (input.brake > 0 && speed > 0.5) {
        accel = -C.CAR_BRAKE_DECEL * input.brake;
      } else if (input.brake > 0) {
        if (speed > -C.CAR_REVERSE_SPEED) accel = -C.CAR_REVERSE_ACCEL * input.brake;
      } else if (input.throttle > 0) {
        if (speed < topSpeed) {
          const fall = 1 - C.CAR_ACCEL_FALLOFF * Math.min(1, Math.max(0, speed) / topSpeed);
          const nearLimit = Math.min(1, (topSpeed - speed) / 1.5);
          accel = C.CAR_ACCEL * fall * nearLimit * input.throttle * boost.accelMul * this.enginePowerMul;
        }
      } else if (absSpeed > 0.2) {
        accel = -Math.sign(speed) * C.CAR_COAST_DECEL;
      }
      if (speed > topSpeed + 0.5) accel = Math.min(accel, -C.CAR_OVERSPEED_DECEL);
      // Never let braking or coasting push the car through zero in one step.
      if (accel * speed < 0 && Math.abs(accel * dt) > absSpeed && input.brake === 0) accel = -speed / dt;
      if (accel !== 0) {
        this.body.applyImpulse(this.tmp.copy(this.fwd).multiplyScalar(accel * m * dt), true);
      }
      // Downforce presses the car onto the road at speed.
      this.body.applyImpulse(this.tmp.copy(this.upv).multiplyScalar(-C.DOWNFORCE * speed * speed * dt), true);
    }

    const w = this.body.angvel();
    const ang = this.tmp.set(w.x, w.y, w.z);
    let changed = false;

    if (this.assistsEnabled && grounded >= 2) {
      // Roll damping keeps hard cornering from tipping the car.
      const roll = ang.dot(this.fwd);
      ang.addScaledVector(this.fwd, -roll * Math.min(1, C.ROLL_DAMPING * dt));
      changed = true;

      if (d > 0 && absSpeed > 3) {
        // Arcade drift. The car's path bends at a rate set by the steering input,
        // and its nose is held at a slip angle into the turn.
        const vdir = this.scratch.copy(this.vel).addScaledVector(this.upv, -this.vel.dot(this.upv));
        const planar = vdir.length();
        if (planar > 1) {
          vdir.multiplyScalar(1 / planar);
          const rightOfTravel = this.scratch2.crossVectors(vdir, this.upv);
          const lateral = input.steer * C.DRIFT_LATERAL_ACCEL * d;
          this.body.applyImpulse(rightOfTravel.multiplyScalar(lateral * m * dt), true);
          this.body.applyImpulse(vdir.multiplyScalar(-C.DRIFT_DRAG * Math.abs(input.steer) * d * m * dt), true);

          const slip = Math.atan2(this.vel.dot(this.rgt), Math.max(1, this.vel.dot(this.fwd)));
          const held = Math.abs(input.steer) > 0.05;
          const targetSlip = held
            ? -Math.sign(input.steer) * C.DRIFT_TARGET_SLIP * (C.DRIFT_MIN_SLIP_FRACTION + (1 - C.DRIFT_MIN_SLIP_FRACTION) * Math.abs(input.steer))
            : 0;
          const pathYawRate = (input.steer * C.DRIFT_LATERAL_ACCEL) / Math.max(planar, 8);
          let wantYaw = pathYawRate + (slip - targetSlip) * C.DRIFT_SLIP_GAIN; // positive = turning right
          wantYaw = Math.max(-C.DRIFT_MAX_YAW_RATE, Math.min(C.DRIFT_MAX_YAW_RATE, wantYaw));
          const yawNow = -ang.dot(this.upv);
          const blend = (1 - Math.exp(-C.DRIFT_YAW_RESPONSE * dt)) * d;
          ang.addScaledVector(this.upv, -(wantYaw - yawNow) * blend);
        }
      }
    }

    if (this.assistsEnabled && grounded === 0) {
      // In the air: calm the spin and lean back toward wheels-down.
      ang.multiplyScalar(Math.max(0, 1 - C.AIR_ANGULAR_DAMPING * dt));
      const axis = new Vector3().crossVectors(this.upv, WORLD_UP);
      ang.addScaledVector(axis, C.AIR_RIGHTING * dt);
      changed = true;
    }

    if (changed) this.body.setAngvel(ang, true);

    this.vehicle.updateVehicle(dt, undefined, WHEEL_RAY_GROUPS);
  }

  /** Removes the car from the world. */
  dispose(): void {
    this.world.removeVehicleController(this.vehicle);
    this.world.removeRigidBody(this.body);
  }
}
