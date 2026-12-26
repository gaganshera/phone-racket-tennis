import { describe, expect, it } from 'vitest';
import type { Reading } from '../shared/messages.ts';
import { KnockDetector, powerOf, SwingDetector, type Side, type SwingEvent } from '../shared/swing.ts';
import { HIT_AT, join, makeRest, makeSwing, randomFrom, STEP, SWING_LENGTH, type Swing } from '../tools/made-up-swings.ts';

const REST = 500;
type Hit = Extract<SwingEvent, { type: 'hit' }>;
function events(readings: Reading[], setup: Partial<Pick<SwingDetector, 'side' | 'leftHanded' | 'range'>> = {}): SwingEvent[] {
  const detector = Object.assign(new SwingDetector(), { range: 2000 }, setup);
  return readings.map((r) => detector.push(r)).filter((e) => e !== null);
}
const hits = (...args: Parameters<typeof events>) => events(...args).filter((e): e is Hit => e.type === 'hit');
const swinging = (swing: Swing = {}, seed = 1) => join(makeRest(REST), makeSwing(swing, randomFrom(seed)), makeRest(REST));

describe('swing detector', () => {
  const kinds: { side: Side; leftHanded: boolean }[] = [
    { side: 'forehand', leftHanded: false }, { side: 'backhand', leftHanded: false },
    { side: 'forehand', leftHanded: true }, { side: 'backhand', leftHanded: true },
  ];
  it.each(kinds)('finds one swing with the right time and speed: $side, left-handed $leftHanded', (kind) => {
    for (const speed of [500, 700, 1000, 1500]) for (const between of [0, 1.5, -2]) for (const seed of [1, 2, 3]) {
      const found = hits(swinging({ ...kind, speed, between }, seed), kind);
      expect(found).toHaveLength(1);
      expect(Math.abs(found[0].t - (REST + HIT_AT + between))).toBeLessThan(7);
      expect(Math.abs(found[0].speed / speed - 1)).toBeLessThan(0.03);
      expect(found[0].beyondLimit).toBe(false);
    }
  });

  it('starts the player before the hit', () => {
    const [start, hit] = events(swinging({ speed: 900 }));
    expect(start.type).toBe('start');
    expect(hit.type).toBe('hit');
    expect(hit.t - start.t).toBeGreaterThan(40);
  });

  it('confirms the hit within 30 ms', () => {
    for (let seed = 1; seed <= 20; seed++) { const [hit] = hits(swinging({ speed: 900 }, seed)); expect(hit.confirmedAt - hit.t).toBeLessThan(30); }
  });

  it('ignores a backswing on its own, even a fast one', () => {
    expect(events(swinging({ speed: 0, backswing: 700 }))).toEqual([]);
  });

  it('does not take the other side\'s swing', () => { expect(hits(swinging({ side: 'backhand', backswing: 0 }), { side: 'forehand' })).toEqual([]); });

  it('ignores wrist twist', () => {
    expect(events(swinging({ speed: 0, backswing: 0, twist: 1500 }))).toEqual([]);
    const [hit] = hits(swinging({ speed: 800, twist: 900 }));
    expect(Math.abs(hit.speed / 800 - 1)).toBeLessThan(0.03);
  });

  it('works however the phone is turned in the hand', () => {
    for (const up of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0.6, 0.35, -0.72]] as [number, number, number][]) {
      expect(hits(join(makeSwing({ up, speed: 900 })))).toHaveLength(1);
    }
  });

  it('counts ten swings as ten', () => {
    const swings = Array.from({ length: 10 }, (_, i) => makeSwing({ speed: 600 + i * 80 }, randomFrom(i)));
    const found = hits(join(...swings));
    expect(found).toHaveLength(10);
    found.forEach((hit, i) => expect(Math.abs(hit.t - (i * SWING_LENGTH + HIT_AT))).toBeLessThan(7));
  });

  it('finds the middle of a swing beyond the sensor\'s limit', () => {
    const [hit] = hits(swinging({ speed: 1600, range: 1000, width: 130 }), { range: 1000 });
    expect(hit.beyondLimit).toBe(true);
    expect(Math.abs(hit.t - (REST + HIT_AT))).toBeLessThan(20);
    expect(hit.speed).toBeGreaterThan(950);
  });

  const shaking = (length: number, turn: (t: number) => number, bump: (t: number) => number): Reading[] =>
    Array.from({ length: length / STEP }, (_, i) => {
      const t = i * STEP, w = (turn(t) * Math.PI) / 180;
      return { t, gx: w, gy: w * 0.4, gz: w * 0.3, ax: 9.4 + bump(t), ay: 0.5 * bump(t), az: 2.8 };
    });
  it('ignores walking and bouncing on the spot', () => {
    expect(hits(shaking(60_000, (t) => 170 * Math.sin(t / 160), (t) => 4 * Math.sin(t / 80)))).toEqual([]);
    expect(hits(shaking(60_000, (t) => 230 * Math.sin(t / 60), (t) => 14 * Math.sin(t / 55)))).toEqual([]);
  });

  it('ignores knocks', () => {
    const knock = (t: number) => (t % 1000 < 15 ? 900 : t % 1000 < 30 ? -500 : 0);
    expect(hits(shaking(20_000, knock, (t) => (t % 1000 < 10 ? 50 : 0)))).toEqual([]);
  });

  it('finds a swing from a phone that repeats each value', () => {
    const swing = makeSwing({ speed: 900 }), found = hits(swing.map((r, i) => ({ ...swing[i - (i % 4)], t: r.t })));
    expect(found).toHaveLength(1);
    expect(Math.abs(found[0].t - HIT_AT)).toBeLessThan(25);
  });

  // Real gentle swings are slow and long: at 352 degrees a second, one turned 33 degrees before its hit.
  it('finds a gentle swing', () => { for (let seed = 1; seed <= 20; seed++) expect(hits(swinging({ speed: 370, width: 250 }, seed))).toHaveLength(1); });

  it('drops a swing when the readings stop partway', () => {
    const swing = makeSwing({ speed: 900 });
    const cut = swing.filter((r) => r.t < HIT_AT - 30 || r.t > HIT_AT + 120);
    expect(hits(cut)).toEqual([]);
  });
});

describe('power', () => {
  it('uses one scale, set by the phone with the smaller range', () => {
    expect(powerOf(900, [2000, 1000])).toBe(1);
    expect(powerOf(450, [2000, 1000])).toBe(powerOf(450, [1000, 2000]));
    expect(powerOf(450, [2000, 1000])).toBeCloseTo(0.5);
    expect(powerOf(5000, [2000])).toBe(1);
  });
});

describe('knock detector', () => {
  it('finds each knock once', () => {
    const detector = new KnockDetector(), found: number[] = [];
    for (const r of makeRest(5000)) {
      const t = detector.push(r.t % 1000 < 20 && r.t >= 1000 ? { ...r, az: r.az + 40 * Math.cos(r.t) } : r);
      if (t !== null) found.push(t);
    }
    expect(found).toEqual([1000, 2000, 3000, 4000]);
  });
});
