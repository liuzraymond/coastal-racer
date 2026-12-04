export interface CarInput {
  /** 0..1 */
  throttle: number;
  /** 0..1; reverses when the car is nearly stopped */
  brake: number;
  /** -1 left .. +1 right */
  steer: number;
  /** held */
  drift: boolean;
  /** true only on the step the key went down */
  nitroPressed: boolean;
  shockwavePressed: boolean;
}

export const NO_INPUT: Readonly<CarInput> = Object.freeze({
  throttle: 0,
  brake: 0,
  steer: 0,
  drift: false,
  nitroPressed: false,
  shockwavePressed: false,
});
