import { describe, expect, test } from 'vitest';
import { Nitro, nitroGainPerSecond } from '../src/car/nitro';
import * as C from '../src/config';

const DT = 1 / 60;
const tick = (n: Nitro, seconds: number) => {
  for (let i = 0; i < Math.round(seconds / DT); i++) n.update(DT);
};
const full = () => { const n = new Nitro(); n.level = 1; return n; };

describe('Nitro', () => {
  test('starts idle and empty with no boost', () => {
    const n = new Nitro();
    expect(n.mode).toBe('idle');
    expect(n.level).toBe(0);
    expect(n.boost).toEqual({ accelMul: 1, topSpeedMul: 1 });
    expect(n.marker).toBeNull();
  });

  test('pressNitro with a nearly empty bar does nothing', () => {
    const n = new Nitro();
    n.level = 0.04;
    n.pressNitro();
    expect(n.mode).toBe('idle');
  });

  test('pressNitro starts a burn with the burn boost and opens the sweep', () => {
    const n = full();
    n.pressNitro();
    expect(n.mode).toBe('burn');
    expect(n.boost).toEqual({ accelMul: 1.5, topSpeedMul: 1.2 });
    expect(n.marker).toBe(0);
  });

  test('a full bar burns for 4 seconds, then returns to idle', () => {
    const n = full();
    n.pressNitro();
    tick(n, 3.9);
    expect(n.mode).toBe('burn');
    tick(n, 0.15);
    expect(n.mode).toBe('idle');
    expect(n.level).toBeLessThan(0.005); // only the idle trickle since it ran out
  });

  test('the marker sweeps 0 to 1 in 0.8 s and then closes', () => {
    const n = full();
    n.pressNitro();
    tick(n, 0.4);
    expect(n.marker).toBeCloseTo(0.5, 1);
    tick(n, 0.45);
    expect(n.marker).toBeNull();
    expect(n.mode).toBe('burn');
  });

  test('a second press inside the zone gives perfect nitro', () => {
    const n = full();
    n.pressNitro();
    tick(n, 0.8 * 0.65);
    n.pressNitro();
    expect(n.mode).toBe('perfect');
    expect(n.boost).toEqual({ accelMul: 1.9, topSpeedMul: 1.3 });
    expect(n.marker).toBeNull();
  });

  test('a second press outside the zone stops the burn and keeps the bar', () => {
    const n = full();
    n.pressNitro();
    tick(n, 0.2);
    n.pressNitro();
    expect(n.mode).toBe('idle');
    expect(n.level).toBeCloseTo(1 - 0.25 * 0.2, 2);
  });

  test('a press after the sweep has closed stops the burn', () => {
    const n = full();
    n.pressNitro();
    tick(n, 1.5);
    n.pressNitro();
    expect(n.mode).toBe('idle');
    expect(n.level).toBeGreaterThan(0.5);
  });

  test('a press during perfect nitro stops it and keeps the bar', () => {
    const n = full();
    n.pressNitro();
    tick(n, 0.8 * 0.65);
    n.pressNitro();
    tick(n, 0.5);
    n.pressNitro();
    expect(n.mode).toBe('idle');
    expect(n.level).toBeGreaterThan(0.6);
  });

  test('shockwave needs a full bar', () => {
    const n = new Nitro();
    n.level = 0.9;
    n.pressShockwave();
    expect(n.mode).toBe('idle');
    expect(n.level).toBe(0.9);
  });

  test('shockwave lasts 2 seconds, drains the bar to zero, and cannot be cancelled or refilled', () => {
    const n = full();
    n.pressShockwave();
    expect(n.mode).toBe('shockwave');
    expect(n.boost).toEqual({ accelMul: 2.5, topSpeedMul: 1.45 });
    tick(n, 1);
    expect(n.level).toBeCloseTo(0.5, 1);
    n.pressNitro();
    expect(n.mode).toBe('shockwave');
    const before = n.level;
    n.add(0.3);
    expect(n.level).toBe(before);
    tick(n, 1.05);
    expect(n.mode).toBe('idle');
    expect(n.level).toBeLessThan(0.005); // only the idle trickle since it ran out
  });

  test('shockwave can be fired from a burn if the bar is still full enough', () => {
    const n = full();
    n.pressNitro();
    n.pressShockwave();
    expect(n.mode).toBe('shockwave');
  });

  test('add clamps to 1 and is scaled by fillMul', () => {
    const n = new Nitro();
    n.add(0.1);
    expect(n.level).toBeCloseTo(0.1, 6);
    n.fillMul = 1.5;
    n.add(0.1);
    expect(n.level).toBeCloseTo(0.25, 6);
    n.add(5);
    expect(n.level).toBe(1);
  });

  test('an award during a shockwave is paid when the shockwave ends', () => {
    const n = full();
    n.pressShockwave();
    n.award(0.5);
    expect(n.mode).toBe('shockwave');
    tick(n, 2.05);
    expect(n.mode).toBe('idle');
    expect(n.level).toBeGreaterThanOrEqual(0.5);
    const idle = new Nitro();
    idle.award(0.3);
    expect(idle.level).toBeCloseTo(0.3, 6);
  });

  test('the bar trickles up slowly while idle', () => {
    const n = new Nitro();
    tick(n, 10);
    expect(n.level).toBeCloseTo(0.1, 2);
  });
});

describe('nitroGainPerSecond', () => {
  const base = { speed: 50, slipAngle: 0, isDrifting: false, isAirborne: false };
  test('nothing for driving straight', () => {
    expect(nitroGainPerSecond(base)).toBe(0);
  });
  test('a full-angle drift at speed earns 0.20 per second', () => {
    expect(nitroGainPerSecond({ ...base, isDrifting: true, slipAngle: -0.7 })).toBeCloseTo(0.2, 6);
  });
  test('a shallow or slow drift earns less', () => {
    const shallow = nitroGainPerSecond({ ...base, isDrifting: true, slipAngle: 0.3 });
    const slow = nitroGainPerSecond({ ...base, speed: 20, isDrifting: true, slipAngle: 0.7 });
    expect(shallow).toBeCloseTo(0.1, 6);
    expect(slow).toBeCloseTo(0.2 * (20 / C.NITRO_DRIFT_FULL_SPEED), 6);
  });
  test('airtime earns 0.15 per second', () => {
    expect(nitroGainPerSecond({ ...base, isAirborne: true })).toBeCloseTo(0.15, 6);
  });
});
