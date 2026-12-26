import { describe, expect, it } from 'vitest';
import { countSwings, judgeDelay, judgeFairness, judgeFalseSwings, judgeSteady } from '../shared/checks.ts';
import type { PhoneView } from '../shared/link.ts';

const beeps = Array.from({ length: 100 }, (_, i) => i * 2500);
const hit = (at: number) => ({ at, confirming: 18 });

describe('checks', () => {
  it('swings count: 98 is enough, 97 is not, and a double fails', () => {
    const all = beeps.map((b) => hit(b + 400));
    expect(countSwings(beeps, all).passed).toBe(true);
    expect(countSwings(beeps, all.slice(2)).passed).toBe(true);
    expect(countSwings(beeps, all.slice(3)).passed).toBe(false);
    expect(countSwings(beeps, [...all, hit(700)])).toMatchObject({ passed: false, numbers: { extra: 1 } });
  });
  it('swings count: a swing just before the beep belongs to it', () => { expect(countSwings(beeps, beeps.map((b) => hit(b - 300))).passed).toBe(true); });
  it('false swings: one each is allowed', () => {
    expect(judgeFalseSwings({ 1: 1, 2: 0 }).passed).toBe(true);
    expect(judgeFalseSwings({ 1: 2 }).passed).toBe(false);
    expect(judgeFalseSwings({}).passed).toBe(false);
  });
  it('delay: needs enough films, and both targets', () => {
    const films = (slow: number) => [...Array<number>(20 - slow).fill(60), ...Array<number>(slow).fill(120)];
    expect(judgeDelay(films(1), []).passed).toBe(true);
    expect(judgeDelay(films(2), []).passed).toBe(false);
    expect(judgeDelay(films(0).slice(1), []).passed).toBe(false);
    expect(judgeDelay(Array<number>(20).fill(75), []).passed).toBe(false);
  });
  it('fair phones: finds a steady difference, and correcting it passes', () => {
    const strapped = (late: number, stronger: number) => beeps.flatMap((at, i) => [
      { player: 1 as const, at, speed: 900 }, { player: 2 as const, at: at + late + (i % 5) - 2, speed: 900 * stronger * (1 + ((i % 3) - 1) * 0.01) },
    ]);
    const before = judgeFairness(strapped(18, 1.1));
    expect(before.passed).toBe(false);
    expect(before.correction!.milliseconds).toBeCloseTo(-18);
    expect(before.correction!.speed).toBeCloseTo(1 / 1.1);
    expect(judgeFairness(strapped(18 + before.correction!.milliseconds, 1.1 * before.correction!.speed))).toMatchObject({ passed: true, correction: null });
  });
  it('fair phones: a swing only one phone saw is reported and does not count', () => {
    const hits = beeps.flatMap((at) => [{ player: 1 as const, at, speed: 900 }, { player: 2 as const, at, speed: 900 }]);
    expect(judgeFairness(hits.slice(1), 100)).toMatchObject({ passed: false, numbers: { pairs: 99, alone: 1 } });
  });
  it('steady connection: fails on a long gap, a disconnect or a missing phone', () => {
    const phones = [{ player: 1, longGaps: 0, missing: 0 }, { player: 2, longGaps: 0, missing: 0 }] as PhoneView[];
    expect(judgeSteady(phones, 0, { 1: 99, 2: 40 }).passed).toBe(true);
    expect(judgeSteady(phones, 0, { 1: 101, 2: 40 }).passed).toBe(false);
    expect(judgeSteady(phones, 1, { 1: 20, 2: 40 }).passed).toBe(false);
    expect(judgeSteady(phones.slice(1), 0, { 2: 40 }).passed).toBe(false);
  });
});
