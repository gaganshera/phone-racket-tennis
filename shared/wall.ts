import { BALL, COURT, isIn, position, timeAt, type Arc, type Spot } from './flight.ts';
import { BallJudge, TIMING, type Judged } from './judge.ts';
import { aimShot, aimSwing, along, dribble, HOME, meet, outward, RUN, Runner, strike, strikeNet, Timeline, type Coming } from './strokes.ts';
import type { Side } from './swing.ts';

export { REACH, type Coming } from './strokes.ts';
/** Where the wall stands, a little behind the far line. */
export const WALL = { z: -13.8, halfWidth: 7, height: 3.4 } as const;

export type Fault = 'miss' | 'out' | 'net';
export type RallyEvent =
  | { type: 'coming'; side: Side; arrival: number }
  | { type: 'bounce' | 'wall' | 'net'; at: number; spot: Spot }
  | { type: 'over'; fault: Fault; hits: number };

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
  private readonly plan = new Timeline();
  private events: RallyEvent[] = [];
  private readonly runner = new Runner();
  private balls = 0;

  constructor(random: () => number = Math.random) { this.random = random; }

  /** The wall sends the first ball, an easy one to the forehand. */
  start(now: number): void {
    this.hits = 0;
    this.over = null;
    this.coming = null;
    this.judge.clear();
    this.plan.clear();
    this.arcs = [];
    this.runner.goTo(now, HOME, now + 600);
    this.plan.add(now + 700, () => this.fromWall(now + 700, { x: 0, y: 1.1, z: WALL.z }, { x: this.leftHanded ? -1.4 : 1.4, z: 7.5 }, 1.15));
  }

  /** Moves everything up to this moment, and returns what happened since the last call. */
  update(now: number): RallyEvent[] {
    this.plan.run(now);
    if (this.judge.missed(now).length) this.end('miss');
    return this.events.splice(0);
  }

  ball(now: number): Spot | null { return along(this.arcs, now); }

  player(now: number): { x: number; z: number } { return this.runner.at(now); }

  /** A swing at this moment. Returns null if it hit no ball. `aim` is as in a match. */
  swing(at: number, power: number, aim?: (side: Side, error: number) => number | null): Judged | null {
    const { coming } = this, judged = this.judge.swing(at);
    if (!judged || !coming) return null;
    const { error } = judged, from = this.ball(at) ?? coming.spot;
    const out = outward(coming.side, this.leftHanded), aimed = aim?.(coming.side, error) ?? null;
    const { x, z, intoNet } = aimed === null ? aimShot(out, error, power) : aimSwing(aimed, out, error, power);
    this.coming = null;
    // What was planned for a ball that went past no longer happens.
    this.plan.clear();
    this.arcs = this.arcs.filter((a) => a.at <= at);
    this.runner.goTo(at + RUN.reaction, HOME);
    if (intoNet) {
      const { arcs, hits, spot, ground } = strikeNet(at, from, x);
      this.arcs.push(...arcs);
      this.plan.add(hits, () => { this.events.push({ type: 'net', at: hits, spot }); this.end('net'); });
      this.plan.add(ground, () => this.touch('bounce', ground, { ...spot, y: BALL }));
      this.keepBouncing(arcs[2]);
      return judged;
    }
    const quick = Math.abs(error) <= TIMING.perfect ? 0.95 : 1;
    const { arc, lands, after } = strike(at, from, { x, z }, (1.3 - 0.5 * power) * quick, 4 * power);
    this.arcs.push(arc, after);
    this.plan.add(lands, () => {
      this.touch('bounce', lands, { x, y: BALL, z });
      if (isIn(x, z)) this.returns(after, power);
      else { this.keepBouncing(after); this.end('out'); }
    });
    return judged;
  }

  private returns(after: Arc, power: number): void {
    this.hits++;
    const reaches = timeAt(after, WALL.z), spot = position(after, reaches);
    this.plan.add(reaches, () => {
      // Comes back towards the side it was hit to, so a shot into the corner means a run.
      const land = { x: Math.max(-3, Math.min(3, spot.x * 0.6 + (this.random() - 0.5) * 3)), z: 7 + this.random() * 2 };
      const quicker = 0.12 * power + Math.min(0.08, this.hits * 0.008);
      this.fromWall(reaches, { ...spot, z: WALL.z }, land, 1.2 - quicker);
    });
  }

  private fromWall(at: number, from: Spot, land: { x: number; z: number }, seconds: number): void {
    this.touch('wall', at, from);
    const { arc, lands, after } = strike(at, from, land, seconds, 1), start = at + RUN.reaction;
    this.arcs.push(arc, after);
    // The wall is kind: it never sends a ball the player can't reach.
    const met = meet(after, this.player(start), this.leftHanded, start)!;
    this.coming = { side: met.side, arrival: met.arrival, spot: met.spot };
    this.judge.add({ id: ++this.balls, arrival: met.arrival });
    this.runner.goTo(start, met.stand, met.arrival - RUN.early);
    this.events.push({ type: 'coming', side: met.side, arrival: met.arrival });
    this.plan.add(lands, () => this.touch('bounce', lands, position(arc, lands)));
    this.keepBouncing(after);
  }

  private keepBouncing(arc: Arc): void {
    for (const next of dribble(arc)) {
      this.arcs.push(next);
      if (Math.abs(next.from.z) < COURT.halfLength + 8) this.plan.add(next.at, () => this.touch('bounce', next.at, next.from));
    }
  }

  private end(fault: Fault): void {
    if (this.over) return;
    this.over = fault;
    this.coming = null;
    this.judge.clear();
    this.events.push({ type: 'over', fault, hits: this.hits });
  }

  private touch(type: 'bounce' | 'wall', at: number, spot: Spot): void { this.events.push({ type, at, spot }); }
}
