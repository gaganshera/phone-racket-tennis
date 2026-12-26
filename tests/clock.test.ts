import { describe, expect, it } from 'vitest';
import { ClockMatcher } from '../shared/clock.ts';
import { randomFrom } from '../tools/made-up-swings.ts';

/** Worst error in milliseconds over a minute of play, after the first 3 seconds. */
function worstError({ drift = 0, ahead = 5e6, base = 2, jitter = 0, seed = 1, spikes = 0 }): number {
  const random = randomFrom(seed), clock = new ClockMatcher();
  const theirs = (t: number) => t * (1 + drift * 1e-6) + ahead;
  const leg = () => base + jitter * random() ** 3 + (random() < spikes ? 80 * random() : 0);
  let worst = 0;
  for (let t = 0; t < 60_000; t += 100) {
    const reached = t + leg();
    clock.add(t, theirs(reached), reached + leg());
    if (t > 3000) for (const at of [t - 100, t, t + 150]) worst = Math.max(worst, Math.abs(clock.toOurs(theirs(at)) - at));
  }
  return worst;
}

describe('clock matching', () => {
  it('is exact on a perfect connection', () => { expect(worstError({})).toBeLessThan(0.01); });
  it.each([1, 2, 3, 4, 5, 6])('stays within 2 ms with drift and uneven delay (%i)', (seed) => {
    expect(worstError({ drift: seed % 2 ? 40 : -40, jitter: 20, spikes: 0.1, seed, ahead: seed * 3e8 })).toBeLessThan(2);
  });
  it('copes with a clock that runs far too fast', () => { expect(worstError({ drift: 120, jitter: 10, seed: 9 })).toBeLessThan(2); });
  it('converts both ways', () => {
    const clock = new ClockMatcher();
    for (let t = 0; t < 20_000; t += 100) clock.add(t, (t + 1) * 1.00004 + 1.8e6, t + 2);
    expect(clock.toOurs(clock.toTheirs(25_000))).toBeCloseTo(25_000, 6);
    expect(Math.abs(clock.toTheirs(25_000) - (25_000 * 1.00004 + 1.8e6))).toBeLessThan(0.5);
  });
  it('is not ready until it has a few answers', () => {
    const clock = new ClockMatcher();
    for (let i = 0; i < 4; i++) clock.add(i, i, i);
    expect(clock.ready).toBe(false);
    clock.add(5, 5, 5);
    expect(clock.ready).toBe(true);
  });
});
