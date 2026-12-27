import type { Reading } from './messages.ts';
import type { Side } from './swing.ts';

const DEGREES = 180 / Math.PI;
/** Slower than this, in degrees per second, the player is only holding the racket. */
const CALM = 70, CALM_FOR = 100;
const REMEMBER = 3000;

/** What a swing looked like up to the moment of the hit. Nothing later, since the ball has to leave at once. */
export interface Shape {
  /** Which way the phone pointed at the hit, in degrees from where it began. It drifts, so only differences mean anything. */
  heading: number;
  /** The rest are described by `FEATURES`, in the same order. */
  measures: number[];
}
export const FEATURES = [
  'heading at the hit, from where the racket waited', 'furthest back, from where the racket waited', 'turn from furthest back to the hit', 'time from furthest back to the hit',
  'how far the racket points up', 'how fast it rises', 'wrist twist', 'face, left to right', 'face, open or closed', 'heading at the hit, from straight ahead', 'timing',
] as const;

interface Moment { t: number; heading: number; pitch: number; speed: number; twist: number; up: readonly [number, number, number] }

/** Follows which way one phone turns. Positive is to the left, seen from above. */
export class ShapeReader {
  private moments: Moment[] = [];
  private heading = 0;

  /** `up` is which way is up in the phone's axes, from the swing detector. */
  push(r: Reading, up: readonly [number, number, number]): void {
    const last = this.moments.at(-1), gap = last ? Math.min(100, r.t - last.t) : 0;
    this.heading += ((r.gx * up[0] + r.gy * up[1] + r.gz * up[2]) * DEGREES * gap) / 1000;
    this.moments.push({ t: r.t, heading: this.heading, pitch: Math.asin(Math.max(-1, Math.min(1, up[1]))) * DEGREES, speed: Math.hypot(r.gx, r.gy, r.gz) * DEGREES, twist: r.gy * DEGREES, up });
    if (this.moments.length > 40 && this.moments[0].t < r.t - REMEMBER * 1.2) this.moments = this.moments.filter((m) => m.t >= r.t - REMEMBER);
  }

  /** The shape of a swing that hit at this moment, on the phone's clock. Null without enough readings before it. */
  at(t: number, side: Side, leftHanded: boolean): Shape | null {
    const before = this.moments.filter((m) => m.t <= t + 1);
    if (before.length < 60) return null;
    const hit = before[before.length - 1], turn = (side === 'forehand') !== leftHanded ? 1 : -1;
    // Furthest back: where the forward turn began.
    let back = hit;
    for (const m of before) if (m.t > t - 700 && (m.heading - back.heading) * turn < 0) back = m;
    // Where the racket waited: the last calm stretch before that, or simply a moment earlier.
    let from = -1, waited: number | null = null;
    for (let i = before.length - 1; i >= 0; i--) {
      const m = before[i];
      if (m.t > back.t - 80) continue;
      if (m.speed < CALM) { if (from < 0) from = i; if (before[from].t - m.t >= CALM_FOR) { waited = (before[from].heading + m.heading) / 2; break; } } else from = -1;
    }
    waited ??= (before.findLast((m) => m.t < back.t - 350) ?? before[0]).heading;
    const early = before.findLast((m) => m.t <= t - 24) ?? before[0];
    return {
      heading: hit.heading,
      measures: [
        hit.heading - waited, back.heading - waited, Math.abs(hit.heading - back.heading), hit.t - back.t,
        hit.pitch, ((hit.pitch - early.pitch) / Math.max(1, hit.t - early.t)) * 1000, hit.twist, hit.up[0] * 100, hit.up[2] * 100,
      ],
    };
  }
}

/** One aimed swing: what it looked like, and where the player meant it to go. */
export interface Lesson { side: Side; /** -1 left, 1 right. */ target: -1 | 1; shape: Shape; error: number }
/** What was learned about one side: how much each measure says about direction. */
export interface Taught {
  middle: number[]; spread: number[]; weight: number[];
  /** How far a swing aimed fully right turns the heading at the hit away from straight ahead. */
  lean: number;
  /** Where straight ahead seemed to be, judging by each of the last few swings. */
  recent: number[];
}

const median = (v: readonly number[]) => { const s = [...v].sort((a, b) => a - b), h = s.length >> 1; return s.length ? (s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2) : 0; };
/**
 * Headings drift, so straight ahead is worked out from the last few swings on the same side. Each swing's own aim is taken
 * off first: otherwise ten shots to the left in a row would make left look like straight ahead.
 */
const RECENT = 8;

/** All the numbers for one swing, in the order of `FEATURES`. */
const numbers = (shape: Shape, error: number, recent: readonly number[]) => [...shape.measures, recent.length ? shape.heading - median(recent) : 0, error];

/** Solves a small set of equations. */
function solve(a: number[][], b: number[]): number[] {
  const n = b.length, m = a.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < n; i++) {
    let best = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(m[r][i]) > Math.abs(m[best][i])) best = r;
    [m[i], m[best]] = [m[best], m[i]];
    for (let r = 0; r < n; r++) if (r !== i) { const f = m[r][i] / m[i][i]; for (let c = i; c <= n; c++) m[r][c] -= f * m[i][c]; }
  }
  return m.map((row, i) => row[n] / row[i]);
}

function fit(rows: readonly number[][], targets: readonly number[]): Pick<Taught, 'middle' | 'spread' | 'weight'> {
  const count = rows[0].length, middle = Array.from({ length: count }, (_, k) => rows.reduce((s, r) => s + r[k], 0) / rows.length);
  const spread = middle.map((m, k) => Math.sqrt(rows.reduce((s, r) => s + (r[k] - m) ** 2, 0) / rows.length) || 1);
  const x = rows.map((r) => r.map((v, k) => (v - middle[k]) / spread[k])), lift = targets.reduce((s, t) => s + t, 0) / targets.length;
  // Holding the weights small keeps a few chance likenesses from passing for a pattern.
  const hold = rows.length * 0.35;
  const a = middle.map((_, i) => middle.map((__, j) => x.reduce((s, r) => s + r[i] * r[j], 0) + (i === j ? hold : 0)));
  return { middle, spread, weight: solve(a, middle.map((_, i) => x.reduce((s, r, n) => s + r[i] * (targets[n] - lift), 0))) };
}
const score = ({ middle, spread, weight }: Pick<Taught, 'middle' | 'spread' | 'weight'>, row: readonly number[]) =>
  // A wild value counts no more than an unusual one.
  row.reduce((s, v, k) => s + weight[k] * Math.max(-3, Math.min(3, (v - middle[k]) / spread[k])), 0);

const remember = (recent: number[], straight: number) => { recent.push(straight); if (recent.length > RECENT) recent.shift(); };

/** Half the usual difference in heading between swings aimed right and left. */
function leanOf(rounds: readonly (readonly Lesson[])[]): number {
  // Within a round only, since a new round starts from a new heading.
  const gaps = rounds.flatMap((round) => {
    const [left, right] = [-1, 1].map((target) => round.filter((l) => l.target === target).map((l) => l.shape.heading));
    return left.length && right.length ? [(median(right) - median(left)) / 2] : [];
  });
  return median(gaps);
}
function prepare(rounds: readonly (readonly Lesson[])[]): { rows: number[][]; targets: number[]; recent: number[]; lean: number } {
  const lean = leanOf(rounds), rows: number[][] = [], targets: number[] = [];
  let recent: number[] = [];
  for (const round of rounds) {
    recent = [];
    for (const { shape, error, target } of round) {
      rows.push(numbers(shape, error, recent));
      targets.push(target);
      remember(recent, shape.heading - target * lean);
    }
  }
  return { rows, targets, recent, lean };
}

/** Learns from rounds of aimed swings on one side, oldest first. Each needs a few each way. */
export function teach(...rounds: readonly (readonly Lesson[])[]): Taught {
  const { rows, targets, recent, lean } = prepare(rounds);
  return { ...fit(rows, targets), recent, lean };
}

/** The share of swings it gets right when each is hidden from it while it learns. About a half means it can't tell. */
export function selfCheck(...rounds: readonly (readonly Lesson[])[]): number {
  const { rows, targets } = prepare(rounds);
  const right = rows.filter((row, i) => Math.sign(score(fit(rows.filter((_, k) => k !== i), targets.filter((_, k) => k !== i)), row)) === targets[i]).length;
  return right / rows.length;
}

/** Which way a swing was aimed: -1 is far left, 1 far right. Remembers where straight ahead is for the next. */
export function readAim(taught: Taught, shape: Shape, error: number): number {
  const aim = Math.max(-1, Math.min(1, score(taught, numbers(shape, error, taught.recent)) * 1.25));
  remember(taught.recent, shape.heading - aim * taught.lean);
  return aim;
}

/** From this share of swings read the right way, aiming by swing is good enough to use without being asked. */
export const FAIR = 0.7;
/** The share of practice swings read the right way, over both sides. */
export function shareRight(proof: Record<Side, { right: number; of: number }>): number {
  const of = proof.forehand.of + proof.backhand.of;
  return of ? (proof.forehand.right + proof.backhand.right) / of : 0;
}
