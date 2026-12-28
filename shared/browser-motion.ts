import type { Reading } from './messages.ts';

const RADIANS = Math.PI / 180;
/** The swing detector was tuned on phones that report about this often, in milliseconds. Browsers report every 16 or so. */
const USUAL_STEP = 4;
/** A pause longer than this isn't filled in. */
const LONGEST_FILL = 60;
/** For telling the order of the axes: radians turned, and the longest that may take in milliseconds. */
const ENOUGH_TURN = 0.35, LONGEST_STRETCH = 1200;
/** Calm is this many readings in a row with little but gravity, turning slower than this many degrees per second. */
const CALM_READINGS = 4, CALM_TURN = 120;
/** On the owner's swings, one check in fifty is clearly wrong and half are clearly right, so three votes ahead is certain. */
const VOTES = 3;
const VALUES = ['gx', 'gy', 'gz', 'ax', 'ay', 'az'] as const;

/** The parts of a browser's motion event that matter: degrees per second, and m/s² with gravity. */
export interface BrowserMotion {
  t: number;
  rotation: { alpha: number; beta: number; gamma: number };
  gravity: { x: number; y: number; z: number };
}

/**
 * Turns a browser's motion events into the readings the racket app would send. iPhones report gravity upside down. And the
 * main browsers name the rotation axes in another order than the standard says. Should one start to follow it, that shows
 * in the motion itself, since gravity must turn the way the phone does.
 */
export class MotionReader {
  private readonly upsideDown: boolean;
  /** True if alpha, beta and gamma are x, y and z, as in Chrome, Safari and Firefox. The standard says z, x and y. */
  private plainOrder = true;
  private calm = 0;
  /** How many more times the motion spoke against the present order than for it. */
  private against = 0;
  private stretch: { since: number; turned: number; plain: Vector; standard: Vector } | null = null;
  private last: { t: number; motion: BrowserMotion } | null = null;
  private readings: Reading[] = [];

  constructor(isApple: boolean) { this.upsideDown = isApple; }

  push(motion: BrowserMotion): Reading[] {
    const { last } = this;
    if (last && motion.t - last.t < 1) return [];
    if (last) this.compareOrders(last.motion, motion);
    this.last = { t: motion.t, motion };
    const now = this.read(motion, this.plainOrder), previous = this.readings.at(-1);
    const before = this.readings.at(-2) ?? previous;
    this.readings = [...this.readings.slice(-1), now];
    if (!previous || now.t - previous.t > LONGEST_FILL) return [now];
    // A smooth curve from the last reading to this one. It never waits for the next, so it adds no delay.
    const steps = Math.max(1, Math.round((now.t - previous.t) / USUAL_STEP));
    return Array.from({ length: steps }, (_, i) => {
      if (i === steps - 1) return now;
      const u = (i + 1) / steps, made = { t: previous.t + (now.t - previous.t) * u } as Reading;
      for (const name of VALUES) {
        const from = (now[name] - before![name]) / 2, to = (now[name] - previous[name]) / 2;
        made[name] = (2 * u ** 3 - 3 * u ** 2 + 1) * previous[name] + (u ** 3 - 2 * u ** 2 + u) * from + (3 * u ** 2 - 2 * u ** 3) * now[name] + (u ** 3 - u ** 2) * to;
      }
      return made;
    });
  }

  private read({ t, rotation, gravity }: BrowserMotion, plain: boolean): Reading {
    const { alpha, beta, gamma } = rotation, sign = this.upsideDown ? -1 : 1;
    const [x, y, z] = plain ? [alpha, beta, gamma] : [beta, gamma, alpha];
    return { t, gx: x * RADIANS, gy: y * RADIANS, gz: z * RADIANS, ax: gravity.x * sign, ay: gravity.y * sign, az: gravity.z * sign };
  }

  /**
   * Turns gravity along with the phone, once for each order, until it has turned far enough to tell. Then the one that
   * ends up closer to the gravity really measured is right. Only from and to moments when nothing but gravity pulls.
   */
  private compareOrders(a: BrowserMotion, b: BrowserMotion): void {
    const seconds = (b.t - a.t) / 1000, end = this.read(b, false), turning = Math.hypot(b.rotation.alpha, b.rotation.beta, b.rotation.gamma);
    this.calm = Math.abs(Math.hypot(end.ax, end.ay, end.az) - 9.81) < 0.5 && turning < CALM_TURN ? this.calm + 1 : 0;
    const isCalm = this.calm >= CALM_READINGS;
    const restart = () => { this.stretch = isCalm ? { since: b.t, turned: 0, plain: [end.ax, end.ay, end.az], standard: [end.ax, end.ay, end.az] } : null; };
    const { stretch } = this;
    if (!stretch || seconds > 0.05 || b.t - stretch.since > LONGEST_STRETCH) return restart();
    for (const [order, plain] of [['plain', true], ['standard', false]] as const) {
      const p = this.read(a, plain), q = this.read(b, plain);
      stretch[order] = turned(stretch[order], [(p.gx + q.gx) / 2, (p.gy + q.gy) / 2, (p.gz + q.gz) / 2], seconds);
    }
    stretch.turned += turning * RADIANS * seconds;
    if (stretch.turned < ENOUGH_TURN || !isCalm) return;
    const miss = ([x, y, z]: Vector) => (x - end.ax) ** 2 + (y - end.ay) ** 2 + (z - end.az) ** 2, plain = miss(stretch.plain), standard = miss(stretch.standard);
    restart();
    const [current, other] = this.plainOrder ? [plain, standard] : [standard, plain];
    if (current > 8 && other < current / 3) this.against++;
    else if (other > 8 && current < other / 3) this.against = Math.max(-VOTES, this.against - 1);
    if (this.against >= VOTES) { this.plainOrder = !this.plainOrder; this.against = 0; }
  }
}

/** The least time between the phone measuring something and the page hearing of it, in milliseconds. */
const QUICKEST = 1;
/** Readings this much older than usual, for this many in a row, mean the two clocks moved apart. */
const MOVED = 100, MOVED_READINGS = 30;

/**
 * Turns the time a sensor says it measured something into the page's time. Android's sensors count the time the phone was
 * asleep and pages don't, so the two can be days apart. The quickest reading so far shows by how much.
 */
export class MeasuredAt {
  private apart = Infinity;
  private old = 0;

  at(measured: number, now: number): number {
    const apart = now - measured - QUICKEST;
    this.old = apart > this.apart + MOVED ? this.old + 1 : 0;
    if (apart < this.apart || this.old >= MOVED_READINGS) { this.apart = apart; this.old = 0; }
    return measured + this.apart;
  }
}

type Vector = [number, number, number];
/** Something fixed in the world, as the phone sees it after turning. */
function turned([x, y, z]: Vector, [wx, wy, wz]: Vector, seconds: number): Vector {
  const angle = Math.hypot(wx, wy, wz) * seconds;
  if (angle < 1e-9) return [x, y, z];
  const k = -seconds / angle, a = wx * k, b = wy * k, c = wz * k, cos = Math.cos(angle), sin = Math.sin(angle), dot = (a * x + b * y + c * z) * (1 - cos);
  return [x * cos + (b * z - c * y) * sin + a * dot, y * cos + (c * x - a * z) * sin + b * dot, z * cos + (a * y - b * x) * sin + c * dot];
}
