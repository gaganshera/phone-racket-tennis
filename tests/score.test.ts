import { describe, expect, it } from 'vitest';
import type { Player } from '../shared/messages.ts';
import { Score } from '../shared/score.ts';

const play = (score: Score, points: string) => [...points].map((p) => score.point(Number(p) as Player));

describe('scoring', () => {
  it('counts 15, 30, 40, game', () => {
    const score = new Score();
    expect(score.call).toBe('');
    play(score, '112');
    expect(score.call).toBe('30–15');
    expect([score.shown(1), score.shown(2)]).toEqual(['30', '15']);
    expect(play(score, '11')).toEqual(['point', 'game']);
    expect(score.games).toEqual({ 1: 1, 2: 0 });
    expect([score.shown(1), score.shown(2)]).toEqual(['0', '0']);
  });
  it('needs two points in a row from deuce', () => {
    const score = new Score();
    play(score, '111222');
    expect(score.call).toBe('Deuce');
    play(score, '2');
    expect(score.call).toBe('Advantage Blue');
    expect([score.shown(1), score.shown(2)]).toEqual(['', 'Ad']);
    play(score, '1');
    expect(score.call).toBe('Deuce');
    expect(play(score, '11').at(-1)).toBe('game');
  });
  it('says the server\'s points first', () => {
    const score = new Score(3, 2);
    play(score, '1');
    expect(score.call).toBe('0–15');
  });
  it('changes server every game and side every point', () => {
    const score = new Score();
    expect([score.server, score.fromRight]).toEqual([1, true]);
    play(score, '1');
    expect([score.server, score.fromRight]).toEqual([1, false]);
    play(score, '111');
    expect([score.server, score.fromRight]).toEqual([2, true]);
  });
  it('ends a match at 3 games', () => {
    const score = new Score();
    expect(play(score, '111111111111').at(-1)).toBe('match');
    expect(score.winner).toBe(1);
  });
  it('settles two games all with a tie-break, sharing the serve fairly', () => {
    const score = new Score();
    play(score, '1111222211112222');
    expect(score.tieBreak).toBe(true);
    const servers = [...'1212121'].map((p) => { const { server } = score; score.point(Number(p) as Player); return server; });
    expect(servers).toEqual([1, 2, 2, 1, 1, 2, 2]);
    expect(score.call).toBe('4–3 Red');
    expect(play(score, '1')).toEqual(['match']);
  });
  it('a tie-break also needs two clear points', () => {
    const score = new Score(2);
    play(score, '11112222');
    expect(play(score, '12121212').at(-1)).toBe('point');
    expect(score.call).toBe('4 all');
    expect(play(score, '122').includes('match')).toBe(false);
  });
});
