import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MeasuredAt, MotionReader, type BrowserMotion } from '../shared/browser-motion.ts';
import { meet, type MeetStore } from '../shared/meet.ts';
import type { Reading } from '../shared/messages.ts';
import { SwingDetector, type Side } from '../shared/swing.ts';
import { randomFrom } from '../tools/made-up-swings.ts';

const DEGREES = 180 / Math.PI;
interface Recording { side: Side; leftHanded: boolean; gyroscopeRange: number; motion: number[][] }
const swings = readdirSync('recordings').sort().flatMap((file) => readFileSync(`recordings/${file}`, 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Recording)).filter((r) => r.motion.length > 60);
const hitsIn = (readings: readonly Reading[], r: Recording) => {
  const detector = new SwingDetector();
  Object.assign(detector, { side: r.side, leftHanded: r.leftHanded, range: r.gyroscopeRange * DEGREES });
  return readings.flatMap((reading) => { const event = detector.push(reading); return event?.type === 'hit' ? [event] : []; });
};
/** What a browser on this phone would have reported: 60 a second, a little unevenly, rounded to 0.1. */
function asBrowser(motion: number[][], random: () => number, plain: boolean, apple: boolean): BrowserMotion[] {
  const events: BrowserMotion[] = [], round = (v: number) => Math.round(v * 10) / 10;
  let i = 0;
  for (let tick = motion[0][0] + random() * 16; tick < motion.at(-1)![0]; tick += 1000 / 60) {
    const t = tick + (random() - 0.5) * 3;
    while (i + 1 < motion.length && motion[i + 1][0] <= t) i++;
    const [, x, y, z] = motion[i].map((v) => round(v * DEGREES)), [ax, ay, az] = motion[i].slice(4).map((v) => round(v) * (apple ? -1 : 1));
    events.push({ t, rotation: plain ? { alpha: x, beta: y, gamma: z } : { alpha: z, beta: x, gamma: y }, gravity: { x: ax, y: ay, z: az } });
  }
  return events;
}

describe('a phone\'s browser as the racket', () => {
  it.each([['Android', true, false], ['iPhone', true, true]])('finds the owner\'s recorded swings, at the right moment: %s', (_, plain, apple) => {
    const random = randomFrom(3), off: number[] = [];
    let known = 0, extra = 0;
    for (const r of swings) {
      const real = hitsIn(r.motion.map(([t, gx, gy, gz, ax, ay, az]) => ({ t, gx, gy, gz, ax, ay, az })), r);
      if (real.length !== 1) continue;
      known++;
      const reader = new MotionReader(apple), found = hitsIn(asBrowser(r.motion, random, plain, apple).flatMap((m) => reader.push(m)), r);
      const near = found.filter((h) => Math.abs(h.t - real[0].t) < 120);
      if (near.length) off.push(Math.abs(near[0].t - real[0].t));
      extra += found.length - Math.min(1, near.length);
    }
    off.sort((a, b) => a - b);
    expect(known).toBeGreaterThan(500);
    expect(off.length / known).toBeGreaterThan(0.99);
    expect(extra / known).toBeLessThan(0.01);
    expect(off[Math.floor(off.length / 2)]).toBeLessThan(4);
    expect(off[Math.floor(off.length * 0.95)]).toBeLessThan(12);
  });

  /** All the swings one after another, as in a long session. Returns the share of readings whose axes were read right. */
  const session = (plain: boolean, apple: boolean, from = 0): number => {
    const reader = new MotionReader(apple), random = randomFrom(6);
    let t = 0, right = 0, all = 0;
    swings.forEach((r, n) => {
      const events = asBrowser(r.motion, random, plain, apple), start = t + 200 - events[0].t;
      for (const e of events) {
        t = e.t + start;
        const last = reader.push({ ...e, t }).at(-1);
        if (n < from || !last) continue;
        all++;
        if (Math.abs(last.gx * DEGREES - (plain ? e.rotation.alpha : e.rotation.beta)) < 0.001) right++;
      }
    });
    return right / all;
  };
  it('never doubts the right order of axes', () => { expect([session(true, false), session(true, true)]).toEqual([1, 1]); });
  it('works out the order of axes by itself if a browser follows the standard', () => { expect([session(false, false, 200), session(false, true, 200)]).toEqual([1, 1]); });
});

describe('when a reading was measured', () => {
  /** The phone measures every so often. The page looks 60 times a second, and has slept less than the phone. */
  const worst = (every: number, asleep: number): number => {
    const random = randomFrom(4), measured = new MeasuredAt(), off: number[] = [];
    for (let now = 5000; now < 25_000; now += 1000 / 60 + random() - 0.5) {
      const real = Math.floor((now - 1 - random()) / every) * every, t = measured.at(Math.round(real + asleep), now);
      if (now > 7000) off.push(Math.abs(t - real));
    }
    return Math.max(...off);
  };
  it('is right within 2 ms, however often the phone measures or slept', () => {
    for (const every of [5, 8, 10, 20]) for (const asleep of [0, 464_082_000]) expect(worst(every, asleep)).toBeLessThan(2);
  });
  it('is not fooled by one late reading, and follows a clock that jumps', () => {
    const measured = new MeasuredAt();
    for (let t = 0; t < 1000; t += 16) measured.at(t, t + 1);
    expect(measured.at(1000, 1400)).toBe(1000);
    let last = 0;
    for (let t = 1016; t < 2000; t += 16) last = measured.at(t, t + 5001) - (t + 5000);
    expect(last).toBe(0);
  });
});

describe('the meeting point', () => {
  const open = () => { const kept = new Map<string, string>(), store: MeetStore = { get: async (k) => kept.get(k) ?? null, set: async (k, v) => { kept.set(k, v); }, delete: async (k) => { kept.delete(k); } }; return { kept, store }; };
  const room = 'abcdefgh12345678', id = 'call12345678', sdp = 'v=0\r\n';
  const ask = (store: MeetStore, path: string, body?: unknown, now?: number) => meet(new Request(`https://game.test/api/meet/${path}`, body === undefined ? {} : { method: 'PUT', body: typeof body === 'string' ? body : JSON.stringify(body) }), store, now);

  it('passes one call and one answer, then forgets both', async () => {
    const { kept, store } = open();
    expect((await ask(store, `${room}/2/call`, { id, sdp })).status).toBe(204);
    expect(await (await ask(store, room)).json()).toEqual({ 2: { id, sdp } });
    expect((await ask(store, `${room}/2/answer?id=${id}`)).status).toBe(204);
    await ask(store, `${room}/2/answer`, { id, sdp });
    expect(await (await ask(store, room)).json()).toEqual({});
    expect((await ask(store, `${room}/2/answer?id=another12345`)).status).toBe(204);
    expect(await (await ask(store, `${room}/2/answer?id=${id}`)).json()).toEqual({ id, sdp });
    expect(kept.size).toBe(0);
  });
  it('drops calls after a minute, and keeps rooms apart', async () => {
    const { store } = open();
    await ask(store, `${room}/1/call`, { id, sdp }, 1000);
    expect(await (await ask(store, 'zzzzzzzzzzzzzzzz', undefined, 2000)).json()).toEqual({});
    expect(await (await ask(store, room, undefined, 62_000)).json()).toEqual({});
  });
  it('turns away anything else', async () => {
    const { kept, store } = open();
    for (const [path, status] of [['short', 404], [`${room}/3/call`, 404], [`${room}/1/other`, 404], [`${room}/1/call`, 405]] as const) expect((await ask(store, path)).status).toBe(status);
    for (const body of ['not json', 'null', { id: 'x', sdp }, { id, sdp: 'hello' }, { id }]) expect((await ask(store, `${room}/1/call`, body)).status).toBe(400);
    expect((await ask(store, `${room}/1/call`, { id, sdp: `v=0${'a'.repeat(30_000)}` })).status).toBe(413);
    expect(kept.size).toBe(0);
  });
});
