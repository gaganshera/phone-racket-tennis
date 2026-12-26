import type { Reading } from '../shared/messages.ts';
import type { Side } from '../shared/swing.ts';

export const STEP = 5;
const RADIANS = Math.PI / 180;

export interface Swing {
  side?: Side; leftHanded?: boolean;
  /** Fastest rotation, in degrees per second. */
  speed?: number;
  /** Degrees per second of the backswing. */
  backswing?: number;
  /** Length of the forward swing's bell curve, in milliseconds. */
  width?: number;
  /** The hit's distance from the exact reading, in milliseconds. */
  between?: number;
  /** Wrist twist around the phone's long side, in degrees per second. */
  twist?: number;
  noise?: number;
  /** Largest value the gyroscope can report, in degrees per second. */
  range?: number;
  /** Aimed left (-1) or right (1): the racket goes less or further back on that side. */
  aim?: number;
  /** Which way is up in the phone's axes, when held as a racket with its long side level. */
  up?: [number, number, number];
}

/** Repeatable random numbers, so a failing test fails again. */
export function randomFrom(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let n = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

/** When the hit comes in `makeSwing`'s readings, in milliseconds from the first. */
export const HIT_AT = 900;
export const SWING_LENGTH = 1600;

/** A made-up swing: backswing, pause, forward swing and follow-through. */
export function makeSwing(swing: Swing = {}, random = randomFrom(1)): Reading[] {
  const { side = 'forehand', leftHanded = false, speed = 900, backswing = 320, width = 130, between = 0, twist = 0, noise = 4, range = 2000, aim = 0, up = [0.94, 0, 0.342] } = swing;
  const forward = (side === 'forehand') !== leftHanded ? 1 : -1;
  const wobble = () => (random() + random() + random() - 1.5) * noise;
  const limit = (value: number) => Math.max(-range, Math.min(range, value)) * RADIANS;
  return Array.from({ length: SWING_LENGTH / STEP }, (_, i) => {
    const t = i * STEP, from = t - HIT_AT - between;
    const back = t > 150 && t < 600 ? -backswing * (1 + 0.5 * aim * forward) * Math.sin(((t - 150) / 450) * Math.PI) : 0;
    // The follow-through slows more gently than the swing speeds up.
    const main = speed * Math.exp(-0.5 * (from / (from < 0 ? width / 2.2 : width / 1.7)) ** 2);
    const turn = (back + main) * forward, twisting = twist * Math.exp(-0.5 * (from / 60) ** 2);
    const outward = ((turn * RADIANS) ** 2) * 0.35;
    return {
      t, gx: limit(turn * up[0] + wobble()), gy: limit(turn * up[1] + twisting + wobble()), gz: limit(turn * up[2] + wobble()),
      ax: up[0] * 9.81 + wobble() * 0.02, ay: up[1] * 9.81 - Math.min(outward, 60) + wobble() * 0.02, az: up[2] * 9.81 + wobble() * 0.02,
    };
  });
}

/** A phone held still, for this many milliseconds. */
export function makeRest(length: number, random = randomFrom(2)): Reading[] {
  return Array.from({ length: Math.round(length / STEP) }, (_, i) => ({
    t: i * STEP, gx: (random() - 0.5) * 0.05, gy: (random() - 0.5) * 0.05, gz: (random() - 0.5) * 0.05,
    ax: 9.22 + (random() - 0.5) * 0.1, ay: (random() - 0.5) * 0.1, az: 3.35 + (random() - 0.5) * 0.1,
  }));
}

/** Joins stretches of readings into one, with steady times. */
export const join = (...parts: Reading[][]): Reading[] => parts.flat().map((r, i) => ({ ...r, t: i * STEP }));
