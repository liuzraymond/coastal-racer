import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import * as C from '../config';

/** Follows a car from behind on a spring, widening the view with speed and boost. */
export class ChaseCamera {
  private readonly heading = new Vector3(0, 0, 1);
  private readonly pos = new Vector3();
  private readonly look = new Vector3();
  private readonly fwd = new Vector3();
  private readonly tmp = new Vector3();
  private shakeAmount = 0;
  private initialised = false;

  constructor(readonly camera: PerspectiveCamera) {}

  /** Jump straight behind the car on the next update. */
  snap(): void {
    this.initialised = false;
  }

  shake(strength: number): void {
    this.shakeAmount = Math.min(1.2, Math.max(this.shakeAmount, strength));
  }

  /**
   * @param velocity world velocity of the car, used so the camera follows the direction of travel in a drift
   * @param boostAmount 0 (none) .. 1 (strongest boost)
   */
  update(position: Vector3, rotation: Quaternion, velocity: Vector3, boostAmount: number, dt: number): void {
    this.fwd.set(0, 0, 1).applyQuaternion(rotation);
    const speed = velocity.length();
    // Blend the car's nose with its direction of travel.
    const want = this.tmp.copy(this.fwd);
    if (speed > 8 && velocity.dot(this.fwd) > 0) want.multiplyScalar(0.45).addScaledVector(velocity, 0.55 / speed);
    want.y *= 0.5;
    want.normalize();

    const k = this.initialised ? 1 - Math.exp(-C.CAMERA_STIFFNESS * dt) : 1;
    this.heading.lerp(want, k).normalize();

    const targetPos = this.tmp.copy(position)
      .addScaledVector(this.heading, -C.CAMERA_DISTANCE * (1 + 0.12 * boostAmount));
    targetPos.y += C.CAMERA_HEIGHT;
    const targetLook = this.look.copy(position).addScaledVector(this.heading, C.CAMERA_LOOK_AHEAD);
    targetLook.y += 0.9;

    if (!this.initialised) this.pos.copy(targetPos);
    else this.pos.lerp(targetPos, 1 - Math.exp(-C.CAMERA_STIFFNESS * 2.2 * dt));
    this.initialised = true;

    this.camera.position.copy(this.pos);
    if (this.shakeAmount > 0.001) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeAmount;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeAmount * 0.6;
      this.shakeAmount *= Math.exp(-C.CAMERA_SHAKE_DECAY * dt);
    }
    this.camera.lookAt(targetLook);

    const fov = C.CAMERA_FOV
      + C.CAMERA_FOV_SPEED * Math.min(1, speed / C.CAR_TOP_SPEED)
      + C.CAMERA_FOV_BOOST * boostAmount;
    this.camera.fov += (fov - this.camera.fov) * (1 - Math.exp(-5 * dt));
    this.camera.updateProjectionMatrix();
  }
}
