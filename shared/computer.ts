import { TIMING } from './judge.ts';

/** How well the computer plays. Its shots obey the same rules as anyone's: it only chooses when and how hard to swing. */
export interface Level {
  name: string;
  /** Usual timing error, in milliseconds, and how much worse it gets for every metre it has to run. */
  spread: number; running: number;
  power: readonly [least: number, most: number];
  /** How far it aims away from the other player, 0 to 1. */
  cunning: number;
}

/** Tuned on simulated matches against the owner's own timing and power, from their first matches. See `tests/match.test.ts`. */
export const LEVELS = {
  easy: { name: 'Easy', spread: 70, running: 9, power: [0.45, 0.62], cunning: 0.1 },
  medium: { name: 'Medium', spread: 60, running: 8, power: [0.48, 0.68], cunning: 0.25 },
  hard: { name: 'Hard', spread: 54, running: 8, power: [0.5, 0.72], cunning: 0.4 },
} as const satisfies Record<string, Level>;
export type LevelName = keyof typeof LEVELS;

/** What the computer can see when a ball comes, from its own end of the court. */
export interface Situation {
  /** 1 if the ball comes to its right. */
  out: number;
  /** Metres it has to run. */
  run: number;
  /** Where the other player stands, across the court. */
  opponent: number;
  serving: boolean;
}

/** Bell-curve random numbers around 0. */
const wobble = (random: () => number) => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

export function chooseSwing(level: Level, { out, run, opponent, serving }: Situation, random: () => number): { error: number; power: number } {
  const [least, most] = level.power;
  // Late sends the ball out to the side it came to, early across the body. Aim for the emptier side.
  const emptier = Math.abs(opponent) < 0.3 ? (random() < 0.5 ? 1 : -1) : -Math.sign(opponent);
  const aimed = serving ? 0 : emptier * out * level.cunning * (30 + 40 * random());
  const spread = serving ? level.spread * 0.8 : level.spread + level.running * run;
  return { error: Math.max(-300, Math.min(300, aimed + wobble(random) * spread)), power: least + (most - least) * random() };
}
export const wouldHit = (error: number) => Math.abs(error) <= TIMING.window;
