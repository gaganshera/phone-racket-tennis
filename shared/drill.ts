import { BALL, COURT, type Arc, type Spot } from './flight.ts';
import { BallJudge, type Judged } from './judge.ts';
import { along, dribble, HOME, meet, RUN, Runner, strike, Timeline, type Coming } from './strokes.ts';
import type { Side } from './swing.ts';
import { WALL } from './wall.ts';

/** Where the two targets lie, from the player's end: across to each side, and down the court. */
export const TARGET = { x: 2.75, z: -8.6 } as const;
/** From a hit, or a missed ball, to the next one leaving the machine, in milliseconds. */
const REST = 1000;

export interface Task { side: Side; /** -1 left, 1 right. */ target: -1 | 1; /** A test ball: the swing itself must say where it was aimed. */ test: boolean }
export type DrillEvent =
  | { type: 'coming'; task: Task; coming: Coming }
  | { type: 'bounce'; at: number; spot: Spot }
  | { type: 'missed'; task: Task }
  | { type: 'done' };

/** Balls to both sides, each with a target to aim at: many to learn from, then some to test on. */
export class AimDrill {
  coming: Coming | null = null;
  leftHanded = false;
  /** Balls hit so far, and how many there are in all. */
  hit = 0;
  readonly total: number;
  readonly judge = new BallJudge();
  private readonly tasks: Task[];
  private readonly random: () => number;
  private readonly plan = new Timeline();
  private readonly runner = new Runner();
  private arcs: Arc[] = [];
  private events: DrillEvent[] = [];
  private balls = 0;

  /** `lessons` and `tests` are for each side and each target. */
  constructor(lessons: number, tests: number, random: () => number = Math.random) {
    this.random = random;
    const set = (each: number, test: boolean): Task[] => {
      const all = (['forehand', 'backhand'] as const).flatMap((side) => ([-1, 1] as const).flatMap((target) => Array.from({ length: each }, () => ({ side, target, test }))));
      for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
      return all;
    };
    this.tasks = [...set(lessons, false), ...set(tests, true)];
    this.total = this.tasks.length;
  }

  get task(): Task | null { return this.tasks[0] ?? null; }
  start(now: number): void {
    this.runner.goTo(now, HOME, now + 500);
    this.plan.add(now + 1400, () => this.feed(now + 1400));
  }
  update(now: number): DrillEvent[] {
    this.plan.run(now);
    if (this.judge.missed(now).length) {
      // It comes round again later, in the same part.
      const task = this.tasks.shift()!, last = this.tasks.findLastIndex((t) => t.test === task.test);
      this.tasks.splice(last + 1, 0, task);
      this.coming = null;
      this.events.push({ type: 'missed', task });
      this.plan.add(now + REST, () => this.feed(now + REST));
    }
    return this.events.splice(0);
  }
  ball(now: number): Spot | null { return along(this.arcs, now); }
  player(now: number): { x: number; z: number } { return this.runner.at(now); }

  /** A swing at this moment. If it hit, follow with `send`. */
  swing(at: number): (Judged & { task: Task }) | null {
    const judged = this.coming && this.judge.swing(at);
    return judged ? { ...judged, task: this.tasks[0] } : null;
  }

  /** The ball flies to this place across the court: -1 is far left, 1 far right. */
  send(at: number, across: number, power: number): void {
    const from = this.ball(at) ?? this.coming!.spot;
    this.tasks.shift();
    this.hit++;
    this.coming = null;
    this.plan.clear();
    this.arcs = this.arcs.filter((a) => a.at <= at);
    this.runner.goTo(at + RUN.reaction, HOME);
    const land = { x: across * TARGET.x, z: TARGET.z }, { arc, lands, after } = strike(at, from, land, 1.3 - 0.4 * power, 3 * power);
    this.fly(arc, lands, { ...land, y: BALL }, after);
    if (this.tasks.length) this.plan.add(at + REST, () => this.feed(at + REST, true));
    else this.plan.add(lands + 700, () => this.events.push({ type: 'done' }));
  }

  private feed(at: number, keep = false): void {
    const task = this.tasks[0], hand = this.leftHanded ? -1 : 1, right = (task.side === 'forehand' ? 1 : -1) * hand;
    const land = { x: right * (1.5 + this.random() * 0.5), z: 7.2 + this.random() };
    const { arc, lands, after } = strike(at, { x: 0, y: 1, z: WALL.z + 1.6 }, land, 1.12, 1), start = at + RUN.reaction;
    // One ball at a time: the last one has landed by now.
    if (keep) this.arcs = [];
    this.fly(arc, lands, { ...land, y: BALL }, after);
    const met = meet(after, this.player(start), this.leftHanded, start)!;
    this.coming = { side: task.side, arrival: met.arrival, spot: met.spot };
    this.judge.add({ id: ++this.balls, arrival: met.arrival });
    this.runner.goTo(start, met.stand, met.arrival - RUN.early);
    this.events.push({ type: 'coming', task, coming: this.coming });
  }
  private fly(arc: Arc, lands: number, spot: Spot, after: Arc): void {
    this.arcs.push(arc, after);
    this.plan.add(lands, () => this.events.push({ type: 'bounce', at: lands, spot }));
    for (const next of dribble(after)) if (Math.abs(next.from.z) < COURT.halfLength + 8) this.arcs.push(next);
  }
}
