import type { Hit, PhoneView } from './link.ts';
import type { Player } from './messages.ts';
import { median, percentile } from './numbers.ts';

/** Targets from the plan. They are judgements, to adjust after the first session. */
export const TARGETS = {
  swings: { asked: 100, detected: 98, every: 2500 },
  falseSwings: { minutes: 5, most: 1 },
  delay: { usual: 70, most: 100, films: 20 },
  fair: { swings: 100, milliseconds: 10, power: 0.05, share: 0.95 },
  steady: { minutes: 10, gap: 100 },
} as const;

export interface Outcome { passed: boolean; rows: [name: string, value: string][]; numbers: Record<string, unknown> }
const ms = (value: number) => (Number.isFinite(value) ? `${value.toFixed(1)} ms` : 'none');
const percent = (value: number) => (Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : 'none');

/** How long before its beep a swing still belongs to it. */
const EARLY = 600;

/** One swing per beep: how many beeps got a swing, and how many got more than one. */
export function countSwings(beeps: readonly number[], hits: readonly Pick<Hit, 'at' | 'confirming'>[], least: number = TARGETS.swings.detected): Outcome {
  const perBeep = beeps.map((beep, i) => hits.filter((h) => h.at >= beep - EARLY && h.at < (beeps[i + 1] ?? beep + TARGETS.swings.every) - EARLY).length);
  const detected = perBeep.filter((n) => n > 0).length, extra = perBeep.reduce((sum, n) => sum + Math.max(0, n - 1), 0);
  const confirming = hits.map((h) => h.confirming);
  return {
    passed: detected >= least && extra === 0,
    rows: [['Swings found', `${detected} of ${beeps.length}`], ['Counted twice', String(extra)], ['Extra time to confirm a swing', `usually ${ms(median(confirming))}, 19 in 20 under ${ms(percentile(confirming, 0.95))}`]],
    numbers: { beeps: beeps.length, detected, extra, confirmingUsual: median(confirming), confirming95: percentile(confirming, 0.95) },
  };
}

export function judgeFalseSwings(counts: Partial<Record<Player, number>>): Outcome {
  const list = Object.values(counts);
  return {
    passed: list.length > 0 && list.every((n) => n <= TARGETS.falseSwings.most),
    rows: Object.entries(counts).map(([player, n]) => [`${player === '1' ? 'Red' : 'Blue'} false swings`, String(n)]),
    numbers: { falseSwings: counts },
  };
}

/** `filmed` is read off the slow-motion films. `measured` is the part the game can see: from the reading to the picture being drawn. */
export function judgeDelay(filmed: readonly number[], measured: readonly number[]): Outcome {
  const usual = median(filmed), most = percentile(filmed, 0.95);
  return {
    passed: filmed.length >= TARGETS.delay.films && usual < TARGETS.delay.usual && most < TARGETS.delay.most,
    rows: [
      ['Filmed knocks', `${filmed.length} of ${TARGETS.delay.films} needed`], ['Usual delay, filmed', ms(usual)], ['19 in 20 under, filmed', ms(most)],
      ['Part the game can measure', `usually ${ms(median(measured))}, 19 in 20 under ${ms(percentile(measured, 0.95))}`],
    ],
    numbers: { filmed, usual, most, measured },
  };
}

type FairHit = Pick<Hit, 'player' | 'at' | 'speed'>;
/** Matches each red swing with the blue one made by the same movement. */
export function pairHits(hits: readonly FairHit[], within = 200): [FairHit, FairHit][] {
  const blue = hits.filter((h) => h.player === 2), pairs: [FairHit, FairHit][] = [];
  for (const red of hits.filter((h) => h.player === 1)) {
    let best = -1;
    blue.forEach((b, i) => { if (Math.abs(b.at - red.at) <= within && (best < 0 || Math.abs(b.at - red.at) < Math.abs(blue[best].at - red.at))) best = i; });
    if (best >= 0) pairs.push([red, blue.splice(best, 1)[0]]);
  }
  return pairs;
}

/** Also says what correction to the blue phone would remove any steady difference. */
export function judgeFairness(hits: readonly FairHit[], asked: number = TARGETS.fair.swings): Outcome & { correction: { milliseconds: number; speed: number } | null } {
  const { milliseconds, power, share } = TARGETS.fair;
  const pairs = pairHits(hits), late = pairs.map(([red, blue]) => blue.at - red.at), stronger = pairs.map(([red, blue]) => blue.speed / red.speed - 1);
  const time95 = percentile(late.map(Math.abs), share), power95 = percentile(stronger.map(Math.abs), share);
  const steadyTime = median(late), steadyPower = median(stronger), alone = hits.length - pairs.length * 2;
  return {
    passed: pairs.length >= asked && time95 <= milliseconds && power95 <= power,
    rows: [
      ['Swings on both phones', `${pairs.length} of ${asked}`], ['Seen by one phone only', String(alone)],
      ['Hit times differ by', `19 in 20 within ${ms(time95)}, at most ${ms(Math.max(...late.map(Math.abs)))}`],
      ['Power differs by', `19 in 20 within ${percent(power95)}, at most ${percent(Math.max(...stronger.map(Math.abs)))}`],
      ['Steady difference, Blue against Red', `${ms(steadyTime)}, power ${percent(steadyPower)}`],
    ],
    numbers: { pairs: pairs.length, alone, time95, power95, steadyTime, steadyPower, timeDifferences: late, powerDifferences: stronger },
    correction: pairs.length >= 20 && (Math.abs(steadyTime) > 1 || Math.abs(steadyPower) > 0.01) ? { milliseconds: -steadyTime, speed: 1 / (1 + steadyPower) } : null,
  };
}

export function judgeSteady(phones: readonly PhoneView[], disconnects: number, longest: Partial<Record<Player, number>>): Outcome {
  const gaps = Object.values(longest);
  return {
    passed: phones.length === 2 && disconnects === 0 && gaps.length === 2 && gaps.every((g) => g <= TARGETS.steady.gap),
    rows: [
      ...Object.entries(longest).map(([player, gap]): [string, string] => [`${player === '1' ? 'Red' : 'Blue'} longest gap`, ms(gap)]),
      ...phones.map((p): [string, string] => [`${p.player === 1 ? 'Red' : 'Blue'} gaps over ${TARGETS.steady.gap} ms`, String(p.longGaps)]),
      ['Disconnects', String(disconnects)],
    ],
    numbers: { longest, disconnects, phones: phones.map(({ player, longGaps, missing }) => ({ player, longGaps, missing })) },
  };
}
