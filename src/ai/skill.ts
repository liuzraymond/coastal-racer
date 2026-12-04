import * as C from '../config';

export type Difficulty = 'easy' | 'medium' | 'hard';

export interface BotSkill {
  /** 0.75..1.0; scales the cornering budget. */
  cornerGrip: number;
  /** 1.0..1.4; multiplies braking distance. */
  brakeMargin: number;
  /** Radians of aim wobble. */
  steerNoise: number;
  mistakesPerLap: number;
  /** 0..1 chance of taking a good chance to boost. */
  nitroUse: number;
  /** 0..1; above 0.7 the bot will shove the player when alongside. */
  aggression: number;
}

/** Five bots, slow to fast. */
export const BASE_SKILLS: BotSkill[] = [
  { cornerGrip: 0.80, brakeMargin: 1.35, steerNoise: 0.030, mistakesPerLap: 1.2, nitroUse: 0.45, aggression: 0.2 },
  { cornerGrip: 0.85, brakeMargin: 1.28, steerNoise: 0.024, mistakesPerLap: 0.9, nitroUse: 0.55, aggression: 0.3 },
  { cornerGrip: 0.90, brakeMargin: 1.20, steerNoise: 0.018, mistakesPerLap: 0.6, nitroUse: 0.70, aggression: 0.4 },
  { cornerGrip: 0.94, brakeMargin: 1.12, steerNoise: 0.012, mistakesPerLap: 0.4, nitroUse: 0.85, aggression: 0.55 },
  { cornerGrip: 0.98, brakeMargin: 1.05, steerNoise: 0.008, mistakesPerLap: 0.2, nitroUse: 0.95, aggression: 0.65 },
];

/** Grip above 1 is still inside what the car can do; the player's own limit is higher. */
export const MAX_GRIP = 1.04;

const SHIFT: Record<Difficulty, { grip: number; mistakes: number; nitro: number }> = {
  easy: { grip: -0.07, mistakes: 1.5, nitro: -0.15 },
  medium: { grip: 0, mistakes: 1, nitro: 0 },
  hard: { grip: 0.05, mistakes: 0.5, nitro: 0.1 },
};

export function skillsFor(difficulty: Difficulty): BotSkill[] {
  const shift = SHIFT[difficulty];
  return BASE_SKILLS.map((s, i) => ({
    ...s,
    cornerGrip: Math.min(MAX_GRIP, s.cornerGrip + shift.grip),
    mistakesPerLap: s.mistakesPerLap * shift.mistakes,
    nitroUse: Math.max(0, Math.min(1, s.nitroUse + shift.nitro)),
    // On hard, the two fastest bots become willing to ram.
    aggression: difficulty === 'hard' && i >= 3 ? s.aggression + 0.25 : s.aggression,
  }));
}

export interface CatchUp {
  skill: BotSkill;
  nitroFillMul: number;
  enginePowerMul: number;
}

/**
 * Mild rubber banding. gapToPlayer > 0 means the bot is ahead of the player.
 * Leaders ease off through their driving; stragglers drive at their best first,
 * and get a small engine boost only when far behind.
 */
export function applyCatchUp(skill: BotSkill, gapToPlayer: number): CatchUp {
  if (Math.abs(gapToPlayer) <= C.CATCHUP_DEAD_ZONE) return { skill, nitroFillMul: 1, enginePowerMul: 1 };
  const f = Math.max(-1, Math.min(1, gapToPlayer / C.CATCHUP_FULL_GAP));
  if (f > 0) {
    return {
      skill: {
        ...skill,
        cornerGrip: skill.cornerGrip * (1 - C.CATCHUP_SLOWDOWN * f),
        brakeMargin: skill.brakeMargin * (1 + C.CATCHUP_BRAKE_MARGIN * f),
      },
      nitroFillMul: 1,
      enginePowerMul: 1,
    };
  }
  const b = -f;
  return {
    skill: {
      ...skill,
      cornerGrip: skill.cornerGrip + (1 - skill.cornerGrip) * b,
      brakeMargin: skill.brakeMargin + (1 - skill.brakeMargin) * b,
      mistakesPerLap: skill.mistakesPerLap * (1 - b),
    },
    nitroFillMul: 1 + C.CATCHUP_NITRO_FILL * b,
    enginePowerMul: 1 + C.CATCHUP_ENGINE * Math.max(0, (b - 0.5) * 2),
  };
}
