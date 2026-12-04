/** Turns variable frame times into a whole number of fixed simulation steps. */
export class FixedStepper {
  private accumulator = 0;

  constructor(
    private readonly stepSeconds: number,
    private readonly maxStepsPerFrame: number,
  ) {}

  /** Returns the number of steps to run now. Time beyond the cap is dropped. */
  advance(frameSeconds: number): number {
    if (!(frameSeconds > 0)) return 0;
    this.accumulator += frameSeconds;
    let steps = Math.floor(this.accumulator / this.stepSeconds + 1e-9);
    if (steps > this.maxStepsPerFrame) {
      steps = this.maxStepsPerFrame;
      this.accumulator = 0;
    } else {
      this.accumulator = Math.max(0, this.accumulator - steps * this.stepSeconds);
    }
    return steps;
  }

  /** 0..1 fraction toward the next step, for render interpolation. */
  get alpha(): number {
    return this.accumulator / this.stepSeconds;
  }

  reset(): void {
    this.accumulator = 0;
  }
}
