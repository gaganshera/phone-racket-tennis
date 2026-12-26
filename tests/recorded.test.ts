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

/** From the home check on 26 December: the racket coming back to the front after a backswing. */
describe('recorded false swings', () => {
  it.each(load('2026-12-26T18-34-44-183Z.jsonl'))('ignores false swing %i', (_, r) => { expect(hitsIn(r)).toEqual([]); });
});
