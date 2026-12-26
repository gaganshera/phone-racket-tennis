import { BALL, bounce, COURT, isIn, landsAgain, netHeight, position, shot, throwTo, timeAt, type Arc, type Spot } from './flight.ts';
import { aimOf, BallJudge, TIMING, type Judged } from './judge.ts';
import type { Side } from './swing.ts';

/** Where the wall stands, a little behind the far line. */
export const WALL = { z: -13.8, halfWidth: 7, height: 3.4 } as const;
/** How far to the side of the body the ball is hit. */
export const REACH = 0.95;
/** Where the player waits: behind the middle of the near line. */
const HOME = { x: 0, z: 13 } as const;
const RUN = { speed: 6, reaction: 150, shortest: 350, early: 120 } as const;
/** A shot that is timed perfectly stays in. The further off, the wider it goes: past the line from about 107 ms. */
const WIDEST = 4.6;

export type Fault = 'miss' | 'out' | 'net';
export type RallyEvent =
  | { type: 'coming'; side: Side; arrival: number }
  | { type: 'bounce' | 'wall' | 'net'; at: number; spot: Spot }
  | { type: 'over'; fault: Fault; hits: number };
/** The ball on its way to the player: where and when to hit it. */
export interface Coming { side: Side; arrival: number; spot: Spot }
interface Run { from: { x: number; z: number }; to: { x: number; z: number }; start: number; end: number }

/** One player against a wall that sends every good ball back. Knows nothing of screens or phones. */
export class WallRally {
  /** Balls hit in a row that landed in. */
  hits = 0;
  coming: Coming | null = null;
  over: Fault | null = null;
  readonly judge = new BallJudge();
  leftHanded = false;
  private readonly random: () => number;
  private arcs: Arc[] = [];
  private plan: { at: number; act: () => void }[] = [];
  private events: RallyEvent[] = [];
  private run: Run = { from: HOME, to: HOME, start: 0, end: 0 };
  private balls = 0;

  constructor(random: () => number = Math.random) { this.random = random; }

  /** The wall sends the first ball, an easy one to the forehand. */
  start(now: number): void {
    this.hits = 0;
    this.over = null;
    this.coming = null;
    this.judge.clear();
    this.plan = [];
    this.arcs = [];
    this.run = { from: this.player(now), to: HOME, start: now, end: now + 600 };
    this.at(now + 700, () => this.fromWall(now + 700, { x: 0, y: 1.1, z: WALL.z }, { x: this.leftHanded ? -1.4 : 1.4, z: 7.5 }, 1.15));
  }

  /** Moves everything up to this moment, and returns what happened since the last call. */
  update(now: number): RallyEvent[] {
    for (;;) {
      const next = this.plan[0];
      if (!next || next.at > now) break;
      this.plan.shift();
      next.act();
    }
    if (this.judge.missed(now).length) this.end('miss');
    return this.events.splice(0);
  }

  ball(now: number): Spot | null {
    const arc = this.arcs.findLast((a) => a.at <= now);
    return arc ? position(arc, now) : null;
  }

  player(now: number): { x: number; z: number } {
    const { from, to, start, end } = this.run, share = end > start ? Math.max(0, Math.min(1, (now - start) / (end - start))) : 1;
    const eased = share * share * (3 - 2 * share);
    return { x: from.x + (to.x - from.x) * eased, z: from.z + (to.z - from.z) * eased };
  }

  /** A swing at this moment. Returns null if it hit no ball. */
  swing(at: number, power: number): Judged | null {
    const { coming } = this, judged = this.judge.swing(at);
    if (!judged || !coming) return null;
    const { error } = judged, off = Math.abs(error);
    const from = this.ball(at) ?? coming.spot;
    // Early goes across the body, late goes out on the side the ball came to.
    const outward = (coming.side === 'forehand') !== this.leftHanded ? 1 : -1;
    const x = -outward * aimOf(error) * WIDEST;
    // A full swing needs good timing, or it flies long.
    const wild = Math.max(0, power - 0.8) * 5 * (Math.max(0, off - TIMING.perfect) / (TIMING.window - TIMING.perfect));
    const z = -(5.5 + 5 * power + 2.5 * wild);
    this.coming = null;
    // What was planned for a ball that went past no longer happens.
    this.plan = [];
    this.arcs = this.arcs.filter((a) => a.at <= at);
    this.goTo(at + RUN.reaction, HOME, Infinity);
    if (power < 0.5 && off > 90) this.intoNet(at, from, x);
    else {
      const { arc, lands } = shot(at, from, { x, z }, (1.3 - 0.5 * power) * (off <= TIMING.perfect ? 0.95 : 1), 4 * power);
      this.arcs.push(arc);
      this.at(lands, () => this.land(arc, lands, x, z, power));
    }
    return judged;
  }

  private land(arc: Arc, at: number, x: number, z: number, power: number): void {
    this.touch('bounce', at, { x, y: BALL, z });
    const after = bounce(arc, at);
    this.arcs.push(after);
    if (!isIn(x, z)) { this.keepBouncing(after); return this.end('out'); }
    this.hits++;
    const reaches = timeAt(after, WALL.z), spot = position(after, reaches);
    this.at(reaches, () => {
      // Comes back towards the side it was hit to, so a shot into the corner means a run.
      const land = { x: Math.max(-3, Math.min(3, spot.x * 0.6 + (this.random() - 0.5) * 3)), z: 7 + this.random() * 2 };
      const quicker = 0.12 * power + Math.min(0.08, this.hits * 0.008);
      this.fromWall(reaches, { ...spot, z: WALL.z }, land, 1.2 - quicker);
    });
  }

  private fromWall(at: number, from: Spot, land: { x: number; z: number }, seconds: number): void {
    this.touch('wall', at, from);
    const { arc, lands } = shot(at, from, land, seconds, 1), after = bounce(arc, lands);
    this.arcs.push(arc, after);
    // Hit it where it is comfortable: near the waiting place and about waist high.
    let arrival = lands + 300, best = Infinity;
    for (let t = lands + 300; t < landsAgain(after) - 120; t += 10) {
      const p = position(after, t), awkward = Math.abs(p.z - HOME.z) + 4 * Math.abs(p.y - 1);
      if (awkward < best) { best = awkward; arrival = t; }
    }
    const spot = position(after, arrival), me = this.player(at);
    // Slightly prefers the forehand, as most players do.
    const outward = this.leftHanded ? -1 : 1;
    const side: Side = (spot.x - me.x) * outward > -0.4 ? 'forehand' : 'backhand';
    const stand = { x: spot.x - REACH * (side === 'forehand' ? outward : -outward), z: spot.z };
    this.coming = { side, arrival, spot };
    this.judge.add({ id: ++this.balls, arrival });
    this.goTo(at + RUN.reaction, stand, arrival - RUN.early);
    this.events.push({ type: 'coming', side, arrival });
    this.at(lands, () => this.touch('bounce', lands, position(arc, lands)));
    this.keepBouncing(after);
  }

  private intoNet(at: number, from: Spot, x: number): void {
    const meets = { x: from.x + (x - from.x) * 0.5, y: netHeight(x / 2) * 0.55, z: 0.06 };
    const arc = throwTo(at, from, meets, 0.75), hits = at + 750;
    const drop: Arc = { at: hits, from: meets, vx: 0, vy: 0, vz: 0.7, gravity: 9.81 };
    this.arcs.push(arc, drop);
    this.at(hits, () => { this.events.push({ type: 'net', at: hits, spot: meets }); this.end('net'); });
    const ground = hits + Math.sqrt((2 * (meets.y - BALL)) / 9.81) * 1000;
    this.at(ground, () => { this.touch('bounce', ground, position(drop, ground)); });
    const rolling = bounce(drop, ground);
    this.arcs.push(rolling);
    this.keepBouncing(rolling);
  }

  /** Two more bounces, so a lost ball doesn't sink into the ground. */
  private keepBouncing(arc: Arc): void {
    let from = arc;
    for (let i = 0; i < 3; i++) {
      const at = landsAgain(from), next = bounce(from, at);
      const spot = next.from;
      this.arcs.push(next);
      if (Math.abs(spot.z) < COURT.halfLength + 8) this.at(at, () => this.touch('bounce', at, spot));
      from = next;
    }
  }

  private end(fault: Fault): void {
    if (this.over) return;
    this.over = fault;
    this.coming = null;
    this.judge.clear();
    this.events.push({ type: 'over', fault, hits: this.hits });
  }

  private goTo(start: number, to: { x: number; z: number }, by: number): void {
    const from = this.player(start), needs = (Math.hypot(to.x - from.x, to.z - from.z) / RUN.speed) * 1000;
    this.run = { from, to, start, end: Math.min(by, start + Math.max(RUN.shortest, needs * 1.3)) };
  }

  private touch(type: 'bounce' | 'wall', at: number, spot: Spot): void { this.events.push({ type, at, spot }); }
  private at(at: number, act: () => void): void {
    this.plan.push({ at, act });
    this.plan.sort((a, b) => a.at - b.at);
  }
}
