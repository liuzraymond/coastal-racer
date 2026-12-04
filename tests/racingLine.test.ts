import { describe, expect, test } from 'vitest';
import { RacingLine } from '../src/ai/racingLine';
import { BOT_BRAKE_DECEL, BOT_LATERAL_ACCEL, CAR_TOP_SPEED } from '../src/config';
import { realTrack } from './helpers';

const track = realTrack();
const line = new RacingLine(track);
const speed = (s: number) => line.speedAt(s, BOT_LATERAL_ACCEL, CAR_TOP_SPEED, BOT_BRAKE_DECEL);

describe('RacingLine', () => {
  test('the line stays at least 2 m inside the barriers', () => {
    for (let s = 0; s < track.length; s += 3) {
      expect(Math.abs(line.offsetAt(s))).toBeLessThanOrEqual(track.halfWidth - 2 + 1e-6);
    }
  });

  test('the line moves to the inside of corners', () => {
    let hairpin = 0, tightest = 0;
    for (let s = 0; s < track.length; s++) {
      if (Math.abs(track.curvatureAt(s)) > tightest) { tightest = Math.abs(track.curvatureAt(s)); hairpin = s; }
    }
    // Positive curvature is a right turn; the inside is then to the right (positive offset).
    expect(Math.sign(line.offsetAt(hairpin))).toBe(Math.sign(track.curvatureAt(hairpin)));
    expect(Math.abs(line.offsetAt(hairpin))).toBeGreaterThan(2);
  });

  test('the line is smooth: it never moves sideways faster than 15 cm per metre', () => {
    for (let s = 0; s < track.length; s++) {
      expect(Math.abs(line.offsetAt(s + 1) - line.offsetAt(s))).toBeLessThan(0.15);
    }
  });

  test('speed is top speed on the start straight and 15 to 24 m/s in the hairpin', () => {
    expect(speed(0)).toBeCloseTo(CAR_TOP_SPEED, 3);
    let slowest = Infinity;
    for (let s = 0; s < track.length; s++) slowest = Math.min(slowest, speed(s));
    expect(slowest).toBeGreaterThan(15);
    expect(slowest).toBeLessThan(24);
  });

  test('the profile never asks for more braking than the limit', () => {
    for (let s = 0; s < track.length; s++) {
      const v0 = speed(s), v1 = speed(s + 1);
      if (v1 < v0) expect((v0 * v0 - v1 * v1) / 2).toBeLessThanOrEqual(BOT_BRAKE_DECEL + 0.05);
    }
  });

  test('more grip gives a faster profile everywhere it is not already flat out', () => {
    for (let s = 0; s < track.length; s += 10) {
      expect(line.speedAt(s, 16, CAR_TOP_SPEED, 12)).toBeGreaterThanOrEqual(line.speedAt(s, 12, CAR_TOP_SPEED, 12));
    }
  });
});
