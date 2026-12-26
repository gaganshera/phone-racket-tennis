/**
 * Where the ball is at any moment. Metres and seconds, except times, which are milliseconds on the page's clock.
 * The middle of the net is at 0. x is to the right and y up. The near player is at positive z and hits towards -z.
 */
export const COURT = { halfWidth: 4.115, halfLength: 11.885, netMiddle: 0.914, netPost: 1.07, postAt: 5.03 } as const;
/** Bigger than a real ball, so it can be seen across a room. */
export const BALL = 0.07;
const GRAVITY = 9.81;
/** Speed kept in a bounce: upwards, and along the court. */
const BOUNCE = { up: 0.7, along: 0.68 } as const;
/** Every good shot clears the net by at least this much. */
const NET_ROOM = 0.14;

export interface Spot { x: number; y: number; z: number }
/** One smooth curve, from one touch to the next. */
export interface Arc { at: number; from: Spot; vx: number; vy: number; vz: number; gravity: number }

export function position(arc: Arc, time: number): Spot {
  const t = (time - arc.at) / 1000;
  return { x: arc.from.x + arc.vx * t, y: arc.from.y + arc.vy * t - (arc.gravity * t * t) / 2, z: arc.from.z + arc.vz * t };
}

export const netHeight = (x: number) => COURT.netMiddle + (COURT.netPost - COURT.netMiddle) * Math.min(1, Math.abs(x) / COURT.postAt);
/** When the ball reaches this distance along the court. */
export const timeAt = (arc: Arc, z: number) => arc.at + ((z - arc.from.z) / arc.vz) * 1000;

/** A curve that passes through `to` this many seconds later. Topspin pulls the ball down harder than gravity alone. */
export function throwTo(at: number, from: Spot, to: Spot, seconds: number, spin = 0): Arc {
  const gravity = GRAVITY + spin;
  return { at, from, vx: (to.x - from.x) / seconds, vy: (to.y - from.y + (gravity * seconds * seconds) / 2) / seconds, vz: (to.z - from.z) / seconds, gravity };
}

/** A shot that lands at this spot, slowed down just enough to clear the net. `lands` is when it touches the ground. */
export function shot(at: number, from: Spot, land: { x: number; z: number }, seconds: number, spin = 0): { arc: Arc; lands: number } {
  for (let time = seconds; ; time *= 1.03) {
    const arc = throwTo(at, from, { ...land, y: BALL }, time, spin);
    const over = position(arc, timeAt(arc, 0));
    if (over.y - BALL >= netHeight(over.x) + NET_ROOM || time > 4) return { arc, lands: at + time * 1000 };
  }
}

/** The curve after touching the ground at this time. */
export function bounce(arc: Arc, at: number): Arc {
  const from = { ...position(arc, at), y: BALL }, falling = arc.vy - (arc.gravity * (at - arc.at)) / 1000;
  return { at, from, vx: arc.vx * BOUNCE.along, vy: -falling * BOUNCE.up, vz: arc.vz * BOUNCE.along, gravity: GRAVITY };
}

/** When a curve that started on the ground comes back down to it. */
export const landsAgain = (arc: Arc) => arc.at + ((2 * arc.vy) / arc.gravity) * 1000;
export const isIn = (x: number, z: number) => Math.abs(x) <= COURT.halfWidth + BALL && Math.abs(z) <= COURT.halfLength + BALL;
