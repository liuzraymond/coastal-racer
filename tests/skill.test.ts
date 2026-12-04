import { describe, expect, test } from 'vitest';
import { applyCatchUp, BASE_SKILLS, skillsFor } from '../src/ai/skill';

describe('bot skill', () => {
  test('five bots, ordered slow to fast', () => {
    expect(BASE_SKILLS.length).toBe(5);
    for (let i = 1; i < 5; i++) expect(BASE_SKILLS[i].cornerGrip).toBeGreaterThan(BASE_SKILLS[i - 1].cornerGrip);
  });

  test('hard is faster than easy for every bot, and medium is the base', () => {
    const easy = skillsFor('easy'), medium = skillsFor('medium'), hard = skillsFor('hard');
    for (let i = 0; i < 5; i++) {
      expect(hard[i].cornerGrip).toBeGreaterThan(easy[i].cornerGrip);
      expect(hard[i].mistakesPerLap).toBeLessThan(easy[i].mistakesPerLap);
      expect(medium[i]).toEqual(BASE_SKILLS[i]);
      expect(hard[i].cornerGrip).toBeLessThanOrEqual(1.07);
    }
  });

  test('only hard bots are aggressive enough to ram', () => {
    expect(Math.max(...skillsFor('easy').map((s) => s.aggression))).toBeLessThanOrEqual(0.7);
    expect(Math.max(...skillsFor('medium').map((s) => s.aggression))).toBeLessThanOrEqual(0.7);
    expect(skillsFor('hard').filter((s) => s.aggression > 0.7).length).toBe(2);
  });

  test('no catch-up near the player', () => {
    const skill = BASE_SKILLS[2];
    for (const gap of [0, 30, -30]) {
      const c = applyCatchUp(skill, gap);
      expect(c.skill).toEqual(skill);
      expect(c.nitroFillMul).toBe(1);
      expect(c.enginePowerMul).toBe(1);
    }
  });

  test('a bot 300 m ahead corners 5% slower and brakes earlier', () => {
    const skill = BASE_SKILLS[2];
    const c = applyCatchUp(skill, 300);
    expect(c.skill.cornerGrip).toBeCloseTo(skill.cornerGrip * 0.95, 6);
    expect(c.skill.brakeMargin).toBeGreaterThan(skill.brakeMargin);
    expect(c.enginePowerMul).toBe(1);
    expect(applyCatchUp(skill, 5000).skill.cornerGrip).toBeCloseTo(skill.cornerGrip * 0.95, 6);
  });

  test('a bot behind drives better and fills nitro faster; engine help comes last and is capped at 5%', () => {
    const skill = BASE_SKILLS[0];
    const near = applyCatchUp(skill, -100);
    expect(near.skill.cornerGrip).toBeGreaterThan(skill.cornerGrip);
    expect(near.skill.mistakesPerLap).toBeLessThan(skill.mistakesPerLap);
    expect(near.nitroFillMul).toBeGreaterThan(1);
    expect(near.enginePowerMul).toBe(1);
    const far = applyCatchUp(skill, -300);
    expect(far.skill.cornerGrip).toBeCloseTo(1, 6);
    expect(far.skill.mistakesPerLap).toBe(0);
    expect(far.nitroFillMul).toBeCloseTo(1.5, 6);
    expect(far.enginePowerMul).toBeCloseTo(1.05, 6);
    for (const gap of [-400, -1000, -99999]) expect(applyCatchUp(skill, gap).enginePowerMul).toBeLessThanOrEqual(1.05);
  });
});
