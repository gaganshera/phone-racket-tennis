import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LEVELS, type Level } from '../shared/computer.ts';
import { BALL, COURT, type Spot } from '../shared/flight.ts';
import { Match, type MatchEvent } from '../shared/match.ts';
import type { Player } from '../shared/messages.ts';
import { other } from '../shared/score.ts';
import { REACH, turn } from '../shared/strokes.ts';
import { randomFrom } from '../tools/made-up-swings.ts';

type Swing = { error: number; power: number } | null;
type Coming = Extract<MatchEvent, { type: 'coming' }>;
interface Options { until?: number; step?: number; stop?: (events: MatchEvent[]) => boolean; watch?: (now: number, match: Match) => void }

/** Plays with people whose swings `choose` decides. Each swing is heard 40 ms late, as from a phone. */
function play(match: Match, choose: (coming: Coming, n: number) => Swing, { until = 4_000_000, step = 10, stop = () => false, watch }: Options = {}) {
  const events: MatchEvent[] = [], swings: { player: Player; at: number; power: number }[] = [];
  let n = 0;
  match.start(0);
  for (let now = 0; now < until && !match.score.winner && !stop(events); now += step) {
    for (const event of match.update(now)) {
      events.push(event);
      if (event.type !== 'coming' || match.isComputer(event.player)) continue;
      const how = choose(event, n++);
      if (how) swings.push({ player: event.player, at: event.arrival + how.error, power: how.power });
    }
    while (swings[0] && now >= swings[0].at + 40) { const { player, at, power } = swings.shift()!; match.swing(player, at, power); }
    watch?.(now, match);
  }
  return events;
}
type Of<T extends MatchEvent['type']> = Extract<MatchEvent, { type: T }>;
const only = <T extends MatchEvent['type']>(events: MatchEvent[], type: T) => events.filter((e): e is Of<T> => e.type === type);
const good = { error: 0, power: 0.6 };
/** Bell-curve timing, a little early, that misses about 1 ball in 12. */
const person = (random: () => number, spread = 66) => (): Swing =>
  ({ error: Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random()) * spread - 20, power: 0.65 + random() * 0.35 });

describe('serving', () => {
  const cases = ([1, 2] as const).flatMap((server) => [false, true].flatMap((leftHanded) => [0.4, 0.7, 1].map((power) => ({ server, leftHanded, power }))));
  it.each(cases)('lands in the box across the court: %o', ({ server, leftHanded, power }) => {
    for (const error of power === 1 ? [-40, 0, 40] : [-80, 0, 80]) {
      const match = new Match({ firstServer: server });
      match.setPlayer(server, { leftHanded });
      // Nobody returns it. Two points, so it is served from the right and then the left.
      const events = play(match, (c) => (c.serving ? { error, power } : null), { stop: (e) => only(e, 'point').length === 2 });
      expect(only(events, 'point').map((p) => [p.winner, p.reason])).toEqual([[server, 'ace'], [server, 'ace']]);
      const first = events.flatMap((e, i) => (e.type === 'coming' && e.serving ? [only(events.slice(i), 'bounce')[0]] : []));
      first.forEach(({ spot }, i) => {
        const seen = server === 1 ? spot : turn(spot), across = -seen.x * (i === 0 ? 1 : -1);
        expect(across).toBeGreaterThan(-BALL);
        expect(across).toBeLessThan(COURT.halfWidth + BALL);
        expect(-seen.z).toBeLessThan(6.4 + BALL);
        expect(-seen.z).toBeGreaterThan(3);
      });
    }
  });

  it('gives a second serve after a fault, and the point away after two', () => {
    const events = play(new Match(), (c) => (c.serving ? { error: 118, power: 0.7 } : null), { stop: (e) => only(e, 'point').length === 1 });
    expect(only(events, 'fault')).toHaveLength(1);
    expect(only(events, 'ready').map((e) => e.second)).toEqual([false, true]);
    expect(only(events, 'point')[0]).toMatchObject({ winner: 2, reason: 'double fault' });
  });

  it('letting the toss drop costs nothing', () => {
    const match = new Match();
    const events = play(match, (_, n) => (n < 3 ? null : good), { stop: (e) => only(e, 'coming').some((c) => !c.serving) });
    expect(only(events, 'toss again')).toHaveLength(3);
    expect(match.score.points).toEqual({ 1: 0, 2: 0 });
  });
});

describe('rally', () => {
  it('goes back and forth while both hit well', () => {
    const events = play(new Match({ random: randomFrom(2) }), () => good, { until: 120_000 });
    const coming = only(events, 'coming');
    expect(only(events, 'point')).toEqual([]);
    expect(coming.length).toBeGreaterThan(60);
    for (let i = 1; i < coming.length; i++) expect(coming[i].player).toBe(other(coming[i - 1].player));
  });

  it('leaves at least 1.15 seconds from one hit to the next, and brings the player to the ball', () => {
    const random = randomFrom(3);
    for (let game = 0; game < 6; game++) {
      const reached: number[] = [], match = new Match({ random, firstServer: game % 2 ? 2 : 1 });
      const events = play(match, person(random, 45), { until: 200_000, step: 5, watch: (now) => {
        for (const player of [1, 2] as const) {
          const coming = match.coming(player);
          if (!coming || match.isServing(player) || Math.abs(now - coming.arrival) > 2.5) continue;
          const me = match.place(player, now);
          reached.push(Math.abs(Math.abs(coming.spot.x - me.x) - REACH) + Math.abs(coming.spot.z - me.z));
          expect(coming.spot.y).toBeGreaterThan(0.5);
          expect(coming.spot.y).toBeLessThan(1.7);
        }
      } });
      expect(Math.max(...reached)).toBeLessThan(0.03);
      const coming = only(events, 'coming');
      for (let i = 1; i < coming.length; i++) if (!coming[i].serving) expect(coming[i].arrival - coming[i - 1].arrival).toBeGreaterThan(1150);
    }
  });

  it.each([
    ['out', { error: 116, power: 0.7 }, 'out'], ['net', { error: 100, power: 0.4 }, 'net'], ['miss', null, 'miss'],
  ] as const)('loses the point: %s', (_, swing, reason) => {
    // Red serves, Blue returns, then Red goes wrong.
    const events = play(new Match(), (_, n) => (n === 2 ? swing : good), { stop: (e) => only(e, 'point').length === 1 });
    expect(only(events, 'point')[0]).toMatchObject({ winner: 2, reason });
  });

  it('never moves the ball in a jump, nor through the ground', () => {
    const random = randomFrom(5);
    let last: Spot | null = null, touched = 0;
    const match = new Match({ random });
    play(match, person(random), { until: 120_000, step: 4, watch: (now) => {
      const ball = match.ball(now), strokes = match.strokes;
      // A swing is heard 40 ms late, and a new serve starts a new ball.
      if (ball && last && strokes === touched && strokes > 0) expect(Math.hypot(ball.x - last.x, ball.y - last.y, ball.z - last.z)).toBeLessThan(0.25);
      if (ball) expect(ball.y).toBeGreaterThan(-0.02);
      [last, touched] = [ball, strokes];
    } });
  });
});

describe('fairness', () => {
  it('treats both ends exactly alike', () => {
    const played = ([1, 2] as const).map((server) => {
      const random = randomFrom(11), events = play(new Match({ firstServer: server, random: () => 0.5 }), person(random));
      const seen = (player: Player) => (player === server ? 'server' : 'other');
      return events.map((e) => {
        if ('spot' in e) { const { x, y, z } = server === 1 ? e.spot : turn(e.spot); return [e.type, Math.round(e.at), x.toFixed(6), y.toFixed(6), z.toFixed(6)].join(); }
        return JSON.stringify(e).replace(/("(?:player|server|winner)"):(\d)/g, (_, key: string, p: string) => `${key}:${seen(Number(p) as Player)}`);
      });
    });
    expect(played[0].length).toBeGreaterThan(200);
    expect(played[0].map((s) => s.replace(/-0\.000000/g, '0.000000'))).toEqual(played[1].map((s) => s.replace(/-0\.000000/g, '0.000000')));
  });
});

/** Swings as the owner did in their first matches: a random pick of their real swings, misses included. */
const recorded = readFileSync('recordings/2026-12-26T19-43-47-512Z.jsonl', 'utf8').trim().split('\n')
  .map((line) => JSON.parse(line) as { verdict: string; error: number | null; power: number }).filter((r) => r.verdict !== 'no ball');
const owner = (random: () => number) => (): Swing => {
  const { error, power } = recorded[Math.floor(random() * recorded.length)];
  return error === null ? { error: 200, power: 0.6 } : { error, power };
};

describe('computer', () => {
  /** Share of points won by player 1. */
  const share = (one: Level | null, two: Level, matches: number, seed: number) => {
    const random = randomFrom(seed), won = { 1: 0, 2: 0 };
    for (let m = 0; m < matches; m++) {
      const match = new Match({ random, firstServer: m % 2 ? 2 : 1, computer: { ...(one ? { 1: one } : {}), 2: two } });
      for (const { winner } of only(play(match, owner(random), { step: 25 }), 'point')) won[winner]++;
      expect(match.score.winner).not.toBeNull();
    }
    return won[1] / (won[1] + won[2]);
  };
  it('has no better end', () => { expect(Math.abs(share(LEVELS.medium, LEVELS.medium, 60, 1) - 0.5)).toBeLessThan(0.045); });
  it('gets harder level by level', () => {
    expect(share(LEVELS.medium, LEVELS.easy, 25, 2)).toBeGreaterThan(0.57);
    expect(share(LEVELS.hard, LEVELS.medium, 25, 3)).toBeGreaterThan(0.52);
  });
  it('gives the owner an easy, an even and a hard match', () => {
    const [easy, medium, hard] = [LEVELS.easy, LEVELS.medium, LEVELS.hard].map((level, i) => share(null, level, 120, 20 + i));
    expect(easy).toBeGreaterThan(0.55);
    expect(medium).toBeGreaterThan(0.44);
    expect(medium).toBeLessThan(0.56);
    expect(hard).toBeLessThan(medium - 0.015);
    expect(hard).toBeGreaterThan(0.38);
  });
});

describe('pausing', () => {
  it('plays the point again and keeps the score', () => {
    const match = new Match();
    play(match, (c) => (c.serving ? good : null), { stop: (e) => only(e, 'point').length === 1 });
    match.pause();
    expect(match.update(1e6)).toEqual([]);
    expect(match.ball(1e6)).toBeNull();
    expect(match.swing(1, 1e6, 1)).toBeNull();
    match.resume(1e6);
    expect(match.update(1e6)).toEqual([{ type: 'ready', server: 1, second: false }]);
    expect(match.score.points).toEqual({ 1: 1, 2: 0 });
  });
});
