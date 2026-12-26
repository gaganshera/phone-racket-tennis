import { BALL, bounce, landsAgain, netHeight, position, shot, throwTo, type Arc, type Spot } from './flight.ts';
import { aimOf, TIMING } from './judge.ts';
import type { Side } from './swing.ts';

/*
 * What the practice wall and a match share. Everything here is seen by the player at the near end, who stands at
 * positive z. For the player at the far end, turn the court round with `turn` and `turnArc` first.
 */

/** How far to the side of the body the ball is hit. */
export const REACH = 0.95;
/** Where a player waits: behind the middle of the near line. */
export const HOME = { x: 0, z: 13 } as const;
/** Running: metres per second on average, then milliseconds. */
export const RUN = { speed: 6, reaction: 150, shortest: 350, early: 120 } as const;
/** A shot that is timed perfectly stays in. The further off, the wider it goes: past the line from about 107 ms. */
const WIDEST = 4.6;

export interface Place { x: number; z: number }
/** A ball on its way to a player: where and when to hit it. */
export interface Coming { side: Side; arrival: number; spot: Spot }

export const turn = (s: Spot): Spot => ({ x: -s.x, y: s.y, z: -s.z });
export const turnArc = (a: Arc): Arc => ({ ...a, from: turn(a.from), vx: -a.vx, vz: -a.vz });

/** Things that will happen at known moments, in order. */
export class Timeline {
  private list: { at: number; act: () => void }[] = [];
  add(at: number, act: () => void): void {
    this.list.push({ at, act });
    this.list.sort((a, b) => a.at - b.at);
  }
  clear(): void { this.list = []; }
  run(now: number): void { while (this.list[0]?.at <= now) this.list.shift()!.act(); }
}

/** Where a player is, running smoothly from place to place. */
export class Runner {
  private from: Place = HOME;
  private to: Place = HOME;
  private start = 0;
  private end = 0;

  at(now: number): Place {
    const share = this.end > this.start ? Math.max(0, Math.min(1, (now - this.start) / (this.end - this.start))) : 1;
    const eased = share * share * (3 - 2 * share);
    return { x: this.from.x + (this.to.x - this.from.x) * eased, z: this.from.z + (this.to.z - this.from.z) * eased };
  }
  goTo(start: number, to: Place, by = Infinity): void {
    const from = this.at(start), needs = runTime(from, to) * 1.3;
    [this.from, this.to, this.start, this.end] = [from, to, start, Math.min(by, start + Math.max(RUN.shortest, needs))];
  }
}
export const runTime = (from: Place, to: Place) => (Math.hypot(to.x - from.x, to.z - from.z) / RUN.speed) * 1000;

/** 1 if a ball on this side comes to the player's right. */
export const outward = (side: Side, leftHanded: boolean) => ((side === 'forehand') !== leftHanded ? 1 : -1);

/**
 * Picks where to meet a ball that has bounced: near the waiting place and about waist high, if the player can run there
 * in time. Null if they can't get to it at all.
 */
export function meet(after: Arc, me: Place, leftHanded: boolean, runFrom: number): (Coming & { stand: Place }) | null {
  let best: (Coming & { stand: Place }) | null = null, least = Infinity;
  for (let t = after.at + 300; t < landsAgain(after) - 120; t += 10) {
    const spot = position(after, t), awkward = Math.abs(spot.z - HOME.z) + 4 * Math.abs(spot.y - 1);
    if (awkward >= least) continue;
    // Slightly prefers the forehand, as most players do.
    const side: Side = (spot.x - me.x) * (leftHanded ? -1 : 1) > -0.4 ? 'forehand' : 'backhand';
    const stand = { x: spot.x - REACH * outward(side, leftHanded), z: spot.z };
    if (runTime(me, stand) > t - RUN.early - runFrom) continue;
    least = awkward;
    best = { side, arrival: t, spot, stand };
  }
  return best;
}

/** Where a swing sends the ball. Early goes across the body, late goes out on the side the ball came to. */
export function aimShot(out: number, error: number, power: number): { x: number; z: number; intoNet: boolean } {
  return { x: -out * aimOf(error) * WIDEST, z: -(5.5 + 5 * power + 2.5 * wildness(error, power)), intoNet: power < 0.5 && Math.abs(error) > 90 };
}
/**
 * Where a swing sends the ball when it is aimed by the swing itself. `aim` is -1 for far left and 1 for far right. Timing
 * still matters a little: far off, it drags the ball wide the way it always did.
 */
export function aimSwing(aim: number, out: number, error: number, power: number): { x: number; z: number; intoNet: boolean } {
  return { ...aimShot(out, error, power), x: aim * 3 - out * aimOf(error) * 1.3 };
}
/**
 * A full swing that is badly timed flies long: at full power, from about 94 ms off. 0 to 1. People swing hard by nature,
 * so this only touches the hardest swings.
 */
export const wildness = (error: number, power: number) => {
  const { perfect, window } = TIMING, fine = perfect * 1.5;
  return Math.max(0, power - 0.9) * 10 * (Math.max(0, Math.abs(error) - fine) / (window - fine));
};

/** A shot to this place, and what the ball does after landing. */
export function strike(at: number, from: Spot, land: Place, seconds: number, spin: number): { arc: Arc; lands: number; after: Arc } {
  const { arc, lands } = shot(at, from, land, seconds, spin);
  return { arc, lands, after: bounce(arc, lands) };
}

/** A ball that hits the net on its way to `x` and drops. */
export function strikeNet(at: number, from: Spot, x: number): { arcs: Arc[]; hits: number; spot: Spot; ground: number } {
  const across = from.x + ((x - from.x) * from.z) / (from.z + 8);
  const spot = { x: across, y: netHeight(across) * 0.55, z: 0.06 };
  const arc = throwTo(at, from, spot, 0.75), hits = at + 750;
  const drop: Arc = { at: hits, from: spot, vx: 0, vy: 0, vz: 0.7, gravity: 9.81 };
  const ground = hits + Math.sqrt((2 * (spot.y - BALL)) / 9.81) * 1000;
  return { arcs: [arc, drop, bounce(drop, ground)], hits, spot, ground };
}

/** Where the ball is on a path of arcs, or null before it starts. It never sinks into the ground. */
export function along(arcs: readonly Arc[], now: number): Spot | null {
  const arc = arcs.findLast((a) => a.at <= now);
  if (!arc) return null;
  const spot = position(arc, now);
  return { ...spot, y: Math.max(BALL, spot.y) };
}

/** A few more bounces, so a lost ball doesn't sink into the ground. The first arc is the one after `arc` lands. */
export function dribble(arc: Arc): Arc[] {
  const arcs: Arc[] = [];
  for (let from = arc, i = 0; i < 3; i++) arcs.push((from = bounce(from, landsAgain(from))));
  return arcs;
}
