import type { Reading } from './messages.ts';

const DEGREES = 180 / Math.PI;

/** Tuned on 125 real swings and 7 false ones; keep testing changes on recordings. Speeds are in degrees per second, times in milliseconds. */
export const SWING = {
  startSpeed: 220, startReadings: 2,
  /** Bringing the racket back from a backswing reached 325; the next real swing above that was 352. */
  hitSpeed: 340,
  /** The hit is confirmed once the speed has fallen for this many readings. */
  fallingReadings: 3,
  /** Or once it is below this share of the fastest, for a phone that sometimes repeats a value. */
  clearDrop: 0.85,
  /**
   * A swing can waver on its way up, so below `gentle` the speed must also fall by this share. Higher would catch the last
   * few wavering swings, but make every hit later: at 800, one in ten took 50 ms.
   */
  gentle: 600, gentleDrop: 0.06,
  /** Degrees turned before the hit. A knock is as fast as a swing, but hardly turns the phone. */
  leastTurn: 20,
  rearmAfter: 250, rearmSpeed: 150,
  longestSwing: 1000,
  /** After a pause this long in the readings, a swing under way is dropped. */
  longestGap: 100,
} as const;

/** Full power is this share of the smaller of the two phones' ranges, so both can reach it. */
export const FULL_POWER_SHARE = 0.9;
export type Side = 'forehand' | 'backhand';

export type SwingEvent =
  | { type: 'start'; t: number }
  | { type: 'cancel'; t: number }
  | {
      type: 'hit';
      /** The moment of fastest rotation, on the phone's clock. */
      t: number;
      /** Rotation at that moment, without the wrist twist. */
      speed: number;
      /** The reading that confirmed it. */
      confirmedAt: number;
      /** The swing was faster than the phone can measure. */
      beyondLimit: boolean;
    };

/** Same swing speed, same power, whoever swings and whichever phone they hold. */
export function powerOf(speed: number, phoneRanges: readonly number[]): number {
  return Math.min(1, speed / (FULL_POWER_SHARE * Math.min(...phoneRanges)));
}

/**
 * Finds swings in one phone's readings. Both players use this same code. All times are the phone's own, so Wi-Fi
 * delay can't change the outcome.
 */
export class SwingDetector {
  /** Which side the ball is coming to. A forehand backswing turns the same way as a backhand, so rotation alone can't say. */
  side: Side = 'forehand';
  leftHanded = false;
  /** The gyroscope's largest value, in degrees per second. */
  range = Infinity;

  private up: [number, number, number] | null = null;
  private previous: { t: number; speed: number } | null = null;
  private state: 'waiting' | 'swinging' | 'resting' = 'waiting';
  private fastReadings = 0;
  private startedAt = 0;
  private turned = 0;
  private falling = 0;
  private lastHit = 0;
  private peak: { t: number; speed: number; forward: boolean; before: { t: number; speed: number } | null; after: { t: number; speed: number } | null } | null = null;
  private limit: { from: number; to: number } | null = null;

  /** Which way is up, in the phone's own axes, after the last reading. */
  get upwards(): readonly [number, number, number] { return this.up ?? [0, 1, 0]; }

  push(r: Reading): SwingEvent | null {
    const previous = this.previous;
    if (previous && r.t <= previous.t) return null;
    const gap = previous ? r.t - previous.t : 0;
    const up = this.trackUp(r, gap / 1000);
    const direction = (this.side === 'forehand') !== this.leftHanded ? 1 : -1;
    // Seen from above, a right-hander's forehand turns anticlockwise, which is positive.
    const forward = (r.gx * up[0] + r.gy * up[1] + r.gz * up[2]) * DEGREES * direction;
    const now = { t: r.t, speed: Math.hypot(r.gx, r.gz) * DEGREES };
    const atLimit = Math.max(Math.abs(r.gx), Math.abs(r.gz)) * DEGREES >= this.range * 0.985;
    this.previous = now;

    if (gap > SWING.longestGap) {
      this.fastReadings = 0;
      if (this.state === 'swinging') return this.cancel(r.t);
    }
    if (this.state === 'resting') {
      if (r.t - this.lastHit < SWING.rearmAfter || now.speed >= SWING.rearmSpeed) return null;
      this.state = 'waiting';
      this.fastReadings = 0;
    }
    if (this.state === 'waiting') {
      this.fastReadings = forward > SWING.startSpeed ? this.fastReadings + 1 : 0;
      if (this.fastReadings < SWING.startReadings) return null;
      this.state = 'swinging';
      this.startedAt = r.t;
      this.turned = 0;
      this.falling = 0;
      this.limit = atLimit ? { from: r.t, to: r.t } : null;
      this.peak = { ...now, forward: true, before: previous, after: null };
      return { type: 'start', t: r.t };
    }

    this.turned += (now.speed * gap) / 1000;
    if (atLimit) this.limit = { from: this.limit?.from ?? r.t, to: r.t };
    const peak = this.peak!;
    if (peak.after === null) peak.after = now;
    if (now.speed > peak.speed) this.peak = { ...now, forward: forward > 0, before: previous, after: null };
    this.falling = previous && now.speed < previous.speed && !atLimit ? this.falling + 1 : 0;

    const wavering = peak.speed < SWING.gentle && now.speed > peak.speed * (1 - SWING.gentleDrop);
    const passed = (this.falling >= SWING.fallingReadings && !wavering) || (!atLimit && now.speed < peak.speed * SWING.clearDrop);
    if (peak.speed >= SWING.hitSpeed && passed) {
      if (!peak.forward || this.turned < SWING.leastTurn) return this.cancel(r.t);
      this.state = 'resting';
      const top = this.limit ? { t: (this.limit.from + this.limit.to) / 2, speed: peak.speed } : topOf(peak);
      this.lastHit = top.t;
      return { type: 'hit', ...top, confirmedAt: r.t, beyondLimit: this.limit !== null };
    }
    if (now.speed < SWING.rearmSpeed || r.t - this.startedAt > SWING.longestSwing) return this.cancel(r.t);
    return null;
  }

  private cancel(t: number): SwingEvent {
    this.state = 'waiting';
    this.fastReadings = 0;
    return { type: 'cancel', t };
  }

  /** Which way is up, in the phone's own axes. Rotation carries it through a swing; gravity corrects it in calm moments. */
  private trackUp(r: Reading, seconds: number): [number, number, number] {
    const pull = Math.hypot(r.ax, r.ay, r.az);
    const gravity: [number, number, number] = pull > 0.1 ? [r.ax / pull, r.ay / pull, r.az / pull] : [0, 1, 0];
    if (!this.up || seconds > 0.5) return (this.up = gravity);
    let [x, y, z] = this.up;
    const angle = Math.hypot(r.gx, r.gy, r.gz) * seconds;
    if (angle > 1e-9) {
      // As the phone turns one way, "up" turns the other way as seen from the phone.
      const k = -seconds / angle, a = r.gx * k, b = r.gy * k, c = r.gz * k;
      const cos = Math.cos(angle), sin = Math.sin(angle), dot = (a * x + b * y + c * z) * (1 - cos);
      [x, y, z] = [
        x * cos + (b * z - c * y) * sin + a * dot,
        y * cos + (c * x - a * z) * sin + b * dot,
        z * cos + (a * y - b * x) * sin + c * dot,
      ];
    }
    const calm = Math.abs(pull - 9.81) < 1.5 && Math.hypot(r.gx, r.gy, r.gz) < 2;
    const share = calm ? Math.min(1, seconds * 3) : 0;
    x += (gravity[0] - x) * share; y += (gravity[1] - y) * share; z += (gravity[2] - z) * share;
    const length = Math.hypot(x, y, z) || 1;
    return (this.up = [x / length, y / length, z / length]);
  }
}

/** The top of the curve through the fastest reading and its two neighbours. */
function topOf({ t, speed, before, after }: { t: number; speed: number; before: { t: number; speed: number } | null; after: { t: number; speed: number } | null }) {
  if (!before || !after) return { t, speed };
  const l = before.t - t, r = after.t - t, dl = before.speed - speed, dr = after.speed - speed;
  const bottom = l * r * (l - r);
  if (bottom === 0) return { t, speed };
  const a = (r * dl - l * dr) / bottom, b = (l * l * dr - r * r * dl) / bottom;
  if (a >= 0) return { t, speed };
  const at = Math.max(l, Math.min(r, -b / (2 * a)));
  return { t: t + at, speed: speed + a * at * at + b * at };
}

/** Finds a knock on a table, for the delay check. */
export class KnockDetector {
  private previous: Reading | null = null;
  private last = -Infinity;

  /** The time of the knock, if this reading is one. */
  push(r: Reading): number | null {
    const p = this.previous;
    this.previous = r;
    if (!p || r.t - this.last < 500) return null;
    if (Math.hypot(r.ax - p.ax, r.ay - p.ay, r.az - p.az) < 12) return null;
    this.last = r.t;
    return r.t;
  }
}
