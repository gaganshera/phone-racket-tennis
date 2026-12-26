import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { SwingResult } from '../shared/link.ts';
import { SWING, SwingDetector } from '../shared/swing.ts';

type Recording = SwingResult & { gyroscopeRange: number; motion: number[][] };
const DEGREES = 180 / Math.PI;
const load = (file: string) => readFileSync(`recordings/${file}`, 'utf8').trim().split('\n').map((line, i) => [i + 1, JSON.parse(line) as Recording] as const);
const speedOf = (m: number[]) => Math.hypot(m[1], m[3]) * DEGREES;

function hitsIn(r: Recording) {
  const detector = Object.assign(new SwingDetector(), { side: r.side, leftHanded: r.leftHanded, range: r.gyroscopeRange * DEGREES });
  return r.motion.map(([t, gx, gy, gz, ax, ay, az]) => detector.push({ t, gx, gy, gz, ax, ay, az })).filter((e) => e?.type === 'hit');
}

/** Real swings by one right-handed player, gentle and hard, on both phones, missed balls included. */
describe('recorded swings', () => {
  const recordings = load('2026-12-26T18-22-17-934Z.jsonl');
  const fastest = (r: Recording) => r.motion.reduce((best, m) => (speedOf(m) > speedOf(best) ? m : best));

  it.each(recordings.filter(([, r]) => speedOf(fastest(r)) > SWING.hitSpeed))('finds swing %i once, at its fastest moment', (_, r) => {
    const hits = hitsIn(r);
    expect(hits).toHaveLength(1);
    expect(Math.abs(hits[0]!.t - fastest(r)[0])).toBeLessThan(12);
  });

  it('loses only the three gentlest', () => { expect(recordings.filter(([, r]) => hitsIn(r).length === 0)).toHaveLength(3); });
});

/** From the first rallies against the wall, both sides. The few that waver on the way up may be found at their first peak. */
describe('recorded rallies', () => {
  const swings = load('2026-12-26T19-11-28-254Z.jsonl').filter(([, r]) => r.error !== null);
  const offs = swings.map(([, r]) => {
    const hits = hitsIn(r).map((h) => h!.t - r.motion[0][0] - 1200).filter((t) => Math.abs(t) < 130), near = r.motion.filter((m) => Math.abs(m[0] - r.motion[0][0] - 1200) < 130);
    const top = near.reduce((best, m) => (speedOf(m) > speedOf(best) ? m : best));
    return hits.length === 1 ? Math.abs(hits[0] - (top[0] - r.motion[0][0] - 1200)) : Infinity;
  });
  it('has forehands and backhands', () => { expect(new Set(swings.map(([, r]) => r.side)).size).toBe(2); });
  it('finds every swing exactly once', () => { expect(offs.filter((o) => o === Infinity)).toEqual([]); });
  it('times at least 9 in 10 at their fastest moment', () => { expect(offs.filter((o) => o < 20).length / offs.length).toBeGreaterThan(0.9); });
});

/** Matches against the computer on 27 December, on the Samsung. Swings here are harder, many past the phone's limit. */
describe('recorded matches', () => {
  const all = load('2026-12-26T19-43-47-512Z.jsonl');
  it('finds every swing that hit a ball, once', () => {
    for (const [, r] of all) if (r.error !== null) expect(hitsIn(r).filter((h) => Math.abs(h!.t - r.motion[0][0] - 1200) < 60)).toHaveLength(1);
  });
});

/** From the home check on 26 December: the racket coming back to the front after a backswing. */
describe('recorded false swings', () => {
  it.each(load('2026-12-26T18-34-44-183Z.jsonl'))('ignores false swing %i', (_, r) => { expect(hitsIn(r)).toEqual([]); });
});
