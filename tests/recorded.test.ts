import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { SwingResult } from '../shared/link.ts';
import { SwingDetector } from '../shared/swing.ts';

/** Real swings by one right-handed player, gentle and hard, on both phones. Each recording starts 1.2 s before its moment. */
const FILE = 'recordings/2026-12-26T18-22-17-934Z.jsonl';
type Recording = SwingResult & { gyroscopeRange: number; motion: number[][] };
const DEGREES = 180 / Math.PI;
const recordings = readFileSync(FILE, 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Recording);

describe('recorded swings', () => {
  it('has both phones', () => { expect(new Set(recordings.map((r) => r.player)).size).toBe(2); });

  // The missed balls are here too: each was a real swing, too gentle for the first settings or badly timed.
  it.each(recordings.map((r, i) => [i + 1, r] as const))('finds swing %i once, at its fastest moment', (_, r) => {
    const detector = Object.assign(new SwingDetector(), { side: r.side, leftHanded: r.leftHanded, range: r.gyroscopeRange * DEGREES });
    const hits = r.motion.map(([t, gx, gy, gz, ax, ay, az]) => detector.push({ t, gx, gy, gz, ax, ay, az })).filter((e) => e?.type === 'hit');
    const fastest = r.motion.reduce((best, m) => (Math.hypot(m[1], m[3]) > Math.hypot(best[1], best[3]) ? m : best));
    expect(hits).toHaveLength(1);
    expect(Math.abs(hits[0]!.t - fastest[0])).toBeLessThan(12);
  });
});
