import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FAIR, readAim, selfCheck, ShapeReader, shareRight, teach, type Lesson, type Shape } from '../shared/aim.ts';
import { AimDrill, type DrillEvent } from '../shared/drill.ts';
import type { Reading } from '../shared/messages.ts';
import { Match } from '../shared/match.ts';
import { SwingDetector, type Side } from '../shared/swing.ts';
import { HIT_AT, join, makeRest, makeSwing, randomFrom } from '../tools/made-up-swings.ts';

function shapeOf(readings: Reading[], side: Side, leftHanded = false): Shape {
  const detector = Object.assign(new SwingDetector(), { side, leftHanded, range: 2000 }), reader = new ShapeReader();
  for (const r of readings) {
    const event = detector.push(r);
    reader.push(r, detector.upwards);
    if (event?.type === 'hit') return reader.at(event.t, side, leftHanded)!;
  }
  throw new Error('No hit');
}
const lesson = (side: Side, target: -1 | 1, seed: number, random: () => number): Lesson => ({
  side, target, error: (random() - 0.5) * 150,
  // Backswings vary from swing to swing, nearly as much as aiming changes them.
  shape: shapeOf(join(makeRest(500), makeSwing({ side, aim: target * 0.8, backswing: 300 + (random() - 0.5) * 120, speed: 600 + random() * 500 }, randomFrom(seed))), side),
});

describe('the shape of a swing', () => {
  it('measures the turn from where the racket waited, left being positive', () => {
    const [forehand, backhand] = (['forehand', 'backhand'] as const).map((side) => shapeOf(join(makeRest(500), makeSwing({ side })), side).measures);
    // A forehand goes back to the right first, a backhand to the left.
    expect(forehand[1]).toBeLessThan(-60);
    expect(backhand[1]).toBeGreaterThan(60);
    expect(forehand[2]).toBeCloseTo(backhand[2], 0);
    expect(forehand[0]).toBeCloseTo(-backhand[0], 0);
  });
  it('uses nothing after the hit', () => {
    const swing = join(makeRest(500), makeSwing({})), full = shapeOf(swing, 'forehand'), changed = shapeOf(swing.map((r) => (r.t > 500 + HIT_AT + 40 ? { ...r, gx: 0, gy: 9, gz: 0 } : r)), 'forehand');
    expect(changed).toEqual(full);
  });
});

describe('learning to aim', () => {
  it.each(['forehand', 'backhand'] as const)('tells left from right on swings it has not seen: %s', (side) => {
    const random = randomFrom(5), make = (n: number, from: number) => Array.from({ length: n }, (_, i) => lesson(side, i % 2 ? 1 : -1, from + i, random));
    const lessons = make(20, 1), taught = teach(lessons), tests = make(60, 100);
    expect(selfCheck(lessons)).toBeGreaterThan(0.85);
    expect(tests.filter((t) => Math.sign(readAim(taught, t.shape, t.error)) === t.target).length / tests.length).toBeGreaterThan(0.85);
  });
  it('is not fooled by swings that were never aimed', () => {
    const random = randomFrom(8), swings = readFileSync('recordings/2026-12-26T19-43-47-512Z.jsonl', 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { side: Side; error: number | null; motion: number[][] }).filter((r) => r.side === 'forehand' && r.error !== null);
    const lessons = swings.flatMap((r): Omit<Lesson, 'target'>[] => {
      try { return [{ side: r.side, error: r.error!, shape: shapeOf(r.motion.map(([t, gx, gy, gz, ax, ay, az]) => ({ t, gx, gy, gz, ax, ay, az })), r.side) }]; } catch { return []; }
    });
    expect(lessons.length).toBeGreaterThan(40);
    const scores = Array.from({ length: 40 }, () => selfCheck(lessons.map((l) => ({ ...l, target: random() < 0.5 ? -1 as const : 1 as const }))));
    expect(scores.reduce((s, v) => s + v, 0) / scores.length).toBeLessThan(0.57);
  });
});

describe('the owner\'s aimed swings', () => {
  const rounds = ['2026-12-26T22-22-52-998Z', '2026-12-26T22-26-05-411Z'].map((name) => (JSON.parse(readFileSync(`results/${name}-aim-practice.json`, 'utf8')) as { lessons: Lesson[] }).lessons);
  const of = (side: Side) => rounds.map((round) => round.filter((l) => l.side === side));
  it('are read the right way when hidden from the learning', () => {
    expect(selfCheck(...of('forehand'))).toBeGreaterThanOrEqual(0.88);
    expect(selfCheck(...of('backhand'))).toBeGreaterThanOrEqual(0.95);
  });
  it('are still read when they all go the same way', () => {
    // Learned from one round and tried on the other, both ways round, since 15 swings say little.
    const share = (side: Side, target: number) => {
      const [first, second] = of(side), runs = [[first, second], [second, first]].map(([lessons, others]) => {
        const taught = teach(lessons);
        return others.filter((l) => l.target === target).map((l) => Math.sign(readAim(taught, l.shape, l.error)) === target);
      }).flat();
      return runs.filter(Boolean).length / runs.length;
    };
    for (const target of [-1, 1]) {
      expect(share('forehand', target)).toBeGreaterThan(0.72);
      expect(share('backhand', target)).toBeGreaterThan(0.9);
    }
  });
});

describe('the share read the right way', () => {
  it('counts both sides, and decides whether the swing is used by default', () => {
    expect(shareRight({ forehand: { right: 54, of: 60 }, backhand: { right: 59, of: 60 } })).toBeGreaterThan(FAIR);
    expect(shareRight({ forehand: { right: 5, of: 10 }, backhand: { right: 6, of: 10 } })).toBeLessThan(FAIR);
    expect(shareRight({ forehand: { right: 0, of: 0 }, backhand: { right: 0, of: 0 } })).toBe(0);
  });
});

describe('aim practice', () => {
  const run = (choose: (e: Extract<DrillEvent, { type: 'coming' }>, n: number) => number | null, leftHanded = false) => {
    const drill = new AimDrill(2, 1, randomFrom(4)), seen: DrillEvent[] = [];
    let plan: number | null = null, n = 0;
    drill.leftHanded = leftHanded;
    drill.start(0);
    for (let now = 0; now < 120_000 && !seen.some((e) => e.type === 'done'); now += 8) {
      for (const event of drill.update(now)) { seen.push(event); if (event.type === 'coming') { const error = choose(event, n++); plan = error === null ? null : event.coming.arrival + error; } }
      if (plan !== null && now >= plan + 40) { const hit = drill.swing(plan); expect(hit).not.toBeNull(); drill.send(plan, hit!.task.target, 0.7); plan = null; }
    }
    return { drill, seen };
  };
  it('asks for every side and target equally, lessons first', () => {
    const { drill, seen } = run(() => 0), tasks = seen.flatMap((e) => (e.type === 'coming' ? [e.task] : []));
    expect(drill.hit).toBe(12);
    expect(tasks.map((t) => t.test)).toEqual([...Array<boolean>(8).fill(false), ...Array<boolean>(4).fill(true)]);
    for (const side of ['forehand', 'backhand']) for (const target of [-1, 1]) expect(tasks.filter((t) => t.side === side && t.target === target)).toHaveLength(3);
  });
  it('brings a missed ball back later', () => {
    const { drill, seen } = run((_, n) => (n === 2 ? null : 30));
    expect(seen.filter((e) => e.type === 'missed')).toHaveLength(1);
    expect(seen.filter((e) => e.type === 'coming')).toHaveLength(13);
    expect(drill.hit).toBe(12);
  });
  it.each([false, true])('sends the ball to the side it asks for, left-handed %s', (leftHanded) => {
    for (const e of run(() => 0, leftHanded).seen) if (e.type === 'coming') expect(Math.sign(e.coming.spot.x)).toBe((e.task.side === 'forehand') !== leftHanded ? 1 : -1);
  });
});

describe('a match aimed by swing', () => {
  /** Where Red's second shot lands, after Blue returns the serve. */
  const lands = (aim: number | null, error: number) => {
    const match = new Match();
    let shots = 0, swing: { player: 1 | 2; at: number } | null = null, x: number | null = null;
    match.start(0);
    for (let now = 0; now < 20_000 && x === null; now += 8) {
      for (const e of match.update(now)) {
        if (e.type === 'coming') swing = { player: e.player, at: e.arrival + (shots === 2 ? error : 0) };
        if (e.type === 'bounce' && shots === 3) x = e.spot.x;
      }
      if (swing && now >= swing.at + 30) { match.swing(swing.player, swing.at, 0.6, shots === 2 ? () => aim : undefined); shots++; swing = null; }
    }
    return x!;
  };
  it('goes where the swing says, whatever the timing', () => {
    for (const error of [-60, 0, 60]) { expect(lands(-1, error)).toBeLessThan(-2); expect(lands(1, error)).toBeGreaterThan(2); }
  });
  it('falls back to timing', () => { expect(lands(null, -80)).toBeLessThan(-2); expect(lands(null, 80)).toBeGreaterThan(2); });
});
