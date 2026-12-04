import { expect, test } from 'vitest';
import { FixedStepper } from '../src/loop';

const STEP = 1 / 60;

test('one frame of exactly one step runs one step', () => {
  expect(new FixedStepper(STEP, 5).advance(STEP)).toBe(1);
});

test('half-step frames accumulate', () => {
  const s = new FixedStepper(STEP, 5);
  expect(s.advance(STEP / 2)).toBe(0);
  expect(s.alpha).toBeCloseTo(0.5, 5);
  expect(s.advance(STEP / 2)).toBe(1);
});

test('a very long frame is capped and its backlog dropped', () => {
  const s = new FixedStepper(STEP, 5);
  expect(s.advance(10)).toBe(5);
  expect(s.advance(STEP)).toBe(1);
});

test('negative or NaN frame time runs no steps', () => {
  const s = new FixedStepper(STEP, 5);
  expect(s.advance(-1)).toBe(0);
  expect(s.advance(NaN)).toBe(0);
});
