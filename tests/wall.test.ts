import { describe, expect, it } from 'vitest';
import { BALL, bounce, COURT, netHeight, position, shot, timeAt } from '../shared/flight.ts';
import { REACH, WALL, WallRally, type Coming, type RallyEvent } from '../shared/wall.ts';
import { randomFrom } from '../tools/made-up-swings.ts';

describe('ball flight', () => {
  it('lands where it was aimed, and clears the net', () => {
    for (const x of [-4, 0, 4]) for (const z of [-3, -7, -11.5]) for (const seconds of [0.6, 0.9, 1.3]) {
      const { arc, lands } = shot(1000, { x: 2, y: 1, z: 13 }, { x, z }, seconds, 3);
      const down = position(arc, lands), over = position(arc, timeAt(arc, 0));
      expect(down.x).toBeCloseTo(x, 6);
      expect(down.y).toBeCloseTo(BALL, 6);
      expect(down.z).toBeCloseTo(z, 6);
      expect(over.y).toBeGreaterThan(netHeight(over.x) + BALL);
    }
  });
  it('rises about as high as a real tennis ball after a bounce', () => {
    const { arc, lands } = shot(0, { x: 0, y: 1, z: -12 }, { x: 0, z: 8 }, 1.1), after = bounce(arc, lands);
    const top = after.vy ** 2 / (2 * after.gravity) + BALL;
    expect(top).toBeGreaterThan(0.8);
    expect(top).toBeLessThan(1.6);
  });
});

/** Plays a rally in 8 ms steps. `swing` says how far off to hit each ball, and how hard; null lets it pass. */
function play(swing: (n: number, coming: Coming) => { error: number; power: number } | null, { seed = 1, leftHanded = false, balls = 60 } = {}) {
  const rally = new WallRally(randomFrom(seed)), events: (RallyEvent & { seen: number })[] = [], came: Coming[] = [], calls: string[] = [];
  let fastest = 0, reached = 0, plan: { at: number; power: number } | null = null, last = rally.player(0);
  rally.leftHanded = leftHanded;
  rally.start(0);
  for (let now = 0; now < balls * 5000 && !(rally.over && now > 0) && came.length <= balls; now += 8) {
    for (const event of rally.update(now)) {
      events.push({ ...event, seen: now });
      if (event.type !== 'coming') continue;
      const coming = rally.coming!, how = swing(came.length, coming);
      came.push({ ...coming });
      plan = how && { at: coming.arrival + how.error, power: how.power };
      const there = rally.player(coming.arrival);
      if (Math.abs(Math.abs(coming.spot.x - there.x) - REACH) < 0.02 && Math.abs(coming.spot.z - there.z) < 0.02) reached++;
    }
    // The phone's message arrives a little after the swing.
    if (plan && now >= plan.at + 40) { calls.push(rally.swing(plan.at, plan.power)?.verdict ?? 'none'); plan = null; }
    const me = rally.player(now);
    fastest = Math.max(fastest, Math.hypot(me.x - last.x, me.z - last.z) / 0.008);
    last = me;
  }
  return { rally, events, came, calls, fastest, reached };
}

describe('practice wall', () => {
  it.each([1, 2, 3, 4, 5])('keeps a rally going for as long as the timing is good (%i)', (seed) => {
    const random = randomFrom(seed + 100);
    const { rally, came, calls, fastest, reached } = play(() => ({ error: (random() - 0.5) * 170, power: 0.38 + random() * 0.42 }), { seed });
    expect(rally.over).toBeNull();
    expect(rally.hits).toBeGreaterThanOrEqual(59);
    expect(new Set(calls)).toEqual(new Set(['perfect', 'early', 'late']));
    // The player always gets there in time, without running faster than a person can.
    expect(reached).toBe(came.length);
    expect(fastest).toBeLessThan(11);
    for (const { spot, arrival } of came) {
      expect(spot.y).toBeGreaterThan(0.6);
      expect(spot.y).toBeLessThan(1.4);
      expect(arrival).toBeGreaterThan(0);
    }
    const sides = came.map((c) => c.side);
    for (const side of ['forehand', 'backhand']) expect(sides.filter((s) => s === side).length).toBeGreaterThan(8);
  });

  it('gives at least 1.2 seconds from the wall to the racket, and never drags', () => {
    const { events } = play((n) => ({ error: 0, power: n % 2 ? 1 : 0.38 }));
    const wall = events.flatMap((e) => (e.type === 'wall' ? [e.at] : [])), coming = events.flatMap((e) => (e.type === 'coming' ? [e] : []));
    coming.forEach((c, i) => { expect(c.arrival - wall[i]).toBeGreaterThan(1200); expect(c.arrival - wall[i]).toBeLessThan(2000); });
    for (let i = 1; i < coming.length; i++) expect(coming[i].arrival - coming[i - 1].arrival).toBeLessThan(4500);
  });

  /** Where the first ball lands after a shot. */
  const landing = (error: number, power: number, leftHanded = false) => {
    const { events, rally } = play((n) => (n ? null : { error, power }), { leftHanded });
    const wall = events.findIndex((e) => e.type === 'wall');
    const down = events.slice(wall).flatMap((e) => (e.type === 'bounce' ? [e] : [])).find((e) => e.spot.z < -1);
    return { spot: down?.spot, fault: rally.over, hits: rally.hits };
  };

  it('sends an early forehand across the court and a late one down the line, mirrored for a left-hander', () => {
    expect(landing(-80, 0.6).spot!.x).toBeLessThan(-2);
    expect(landing(80, 0.6).spot!.x).toBeGreaterThan(2);
    expect(Math.abs(landing(0, 0.6).spot!.x)).toBeLessThan(0.5);
    expect(landing(-80, 0.6, true).spot!.x).toBeGreaterThan(2);
  });

  it('makes a harder shot land deeper', () => { expect(landing(0, 0.9).spot!.z).toBeLessThan(landing(0, 0.4).spot!.z - 2); });

  it('calls wide, long and net balls', () => {
    expect(landing(115, 0.7)).toMatchObject({ fault: 'out', hits: 0 });
    const long = landing(102, 1);
    expect(long).toMatchObject({ fault: 'out', hits: 0 });
    expect(-long.spot!.z).toBeGreaterThan(COURT.halfLength);
    expect(landing(100, 0.4)).toMatchObject({ fault: 'net', hits: 0 });
    // A full swing with perfect timing stays in.
    expect(landing(0, 1).hits).toBe(1);
  });

  it('ends the rally when the ball goes past', () => {
    const { rally, events } = play((n) => (n < 3 ? { error: 0, power: 0.6 } : null));
    expect(rally.over).toBe('miss');
    expect(events.at(-1)).toMatchObject({ type: 'over', fault: 'miss', hits: 3 });
  });

  it('never moves the ball in a jump, even when a swing is heard late', () => {
    const rally = new WallRally(randomFrom(3));
    rally.start(0);
    let last = null as ReturnType<WallRally['ball']>, heard = false;
    for (let now = 0; now < 9000; now += 4) {
      rally.update(now);
      const { coming } = rally;
      if (coming && now >= coming.arrival + 30) { rally.swing(coming.arrival, 0.8); last = null; heard = true; continue; }
      const ball = rally.ball(now);
      if (ball && last) expect(Math.hypot(ball.x - last.x, ball.y - last.y, ball.z - last.z)).toBeLessThan(0.2);
      last = ball;
    }
    expect(heard).toBe(true);
    expect(WALL.z).toBeLessThan(-COURT.halfLength);
  });
});
