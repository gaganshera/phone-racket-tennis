import { describe, expect, it } from 'vitest';
import { aimOf, BallJudge } from '../shared/judge.ts';
import { median, percentile } from '../shared/numbers.ts';

const withBalls = (...arrivals: number[]) => { const judge = new BallJudge(); arrivals.forEach((arrival, id) => judge.add({ id, arrival })); return judge; };

describe('judging', () => {
  it.each([[0, 'perfect'], [-40, 'perfect'], [40, 'perfect'], [-41, 'early'], [120, 'late'], [-120, 'early']])('%i ms is %s', (error, verdict) => {
    expect(withBalls(1000).swing(1000 + error)?.verdict).toBe(verdict);
  });
  it('a swing outside the window hits nothing, and the ball can still be hit', () => {
    const judge = withBalls(1000);
    expect(judge.swing(879)).toBeNull();
    expect(judge.swing(1000)?.verdict).toBe('perfect');
  });
  it('a ball is hit once', () => {
    const judge = withBalls(1000);
    judge.swing(1000);
    expect(judge.swing(1010)).toBeNull();
    expect(judge.missed(5000)).toEqual([]);
  });
  it('waits for a late message before calling a miss', () => {
    const judge = withBalls(1000);
    expect(judge.missed(1220)).toEqual([]);
    expect(judge.missed(1221)).toEqual([{ id: 0, arrival: 1000 }]);
    expect(judge.missed(1300)).toEqual([]);
  });
  it('the screen delay moves everything equally', () => {
    const judge = withBalls(1000);
    judge.screenDelay = 50;
    expect(judge.missed(1270)).toEqual([]);
    expect(judge.swing(1050)).toMatchObject({ error: 0, verdict: 'perfect' });
  });
  it('early goes cross-court and late goes down the line', () => {
    expect(aimOf(-120)).toBe(1);
    expect(aimOf(60)).toBe(-0.5);
  });
});

describe('numbers', () => {
  it('finds the middle and the 95th', () => {
    const list = Array.from({ length: 100 }, (_, i) => 100 - i);
    expect(median(list)).toBe(50.5);
    expect(percentile(list, 0.95)).toBe(95);
    expect(percentile([], 0.5)).toBeNaN();
  });
});
