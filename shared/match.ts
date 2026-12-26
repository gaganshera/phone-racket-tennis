import { chooseSwing, wouldHit, type Level } from './computer.ts';
import { BALL, COURT, isIn, landsAgain, position, throwTo, type Arc, type Spot } from './flight.ts';
import { aimOf, BallJudge, TIMING, type Judged, type Verdict } from './judge.ts';
import type { Player } from './messages.ts';
import { other, Score } from './score.ts';
import { aimShot, aimSwing, along, dribble, meet, outward, RUN, Runner, strike, strikeNet, Timeline, turn, turnArc, wildness, type Coming, type Place } from './strokes.ts';
import type { Side } from './swing.ts';

/** How the serve is tossed and where it goes. Metres and milliseconds. */
const SERVE = { toss: 1000, height: 2.45, box: 6.4, wait: 1700, secondWait: 1400, tossAgain: 900 } as const;
/** Time to enjoy a point, and to take in the end of a game, before the next. */
const PAUSE = { point: 2200, game: 3400 } as const;

export type Reason = 'miss' | 'out' | 'net' | 'winner' | 'ace' | 'double fault';
export type MatchEvent =
  | { type: 'ready'; server: Player; second: boolean }
  | { type: 'coming'; player: Player; side: Side; arrival: number; serving: boolean }
  | { type: 'toss again'; server: Player }
  | { type: 'swing starts'; player: Player }
  | { type: 'hit'; player: Player; at: number; power: number; verdict: Verdict; error: number }
  | { type: 'bounce'; at: number; spot: Spot; good: boolean }
  | { type: 'net'; at: number; spot: Spot }
  | { type: 'fault'; server: Player; into: 'net' | 'out' }
  | { type: 'point'; winner: Player; reason: Reason; strokes: number; result: 'point' | 'game' | 'match' };
interface OnCourt { runner: Runner; judge: BallJudge; leftHanded: boolean; coming: Coming | null; computer: Level | null }

export interface MatchOptions { gamesToWin?: number; firstServer?: Player; computer?: Partial<Record<Player, Level>>; random?: () => number }

/**
 * A match between two players, each a person with a phone or the computer. Player 1 is at the near end. Each player's own
 * numbers are kept as seen from their own end, so both are treated exactly alike.
 */
export class Match {
  readonly score: Score;
  /** Hits in this point so far, the serve included. */
  strokes = 0;
  private readonly sides: Record<Player, OnCourt>;
  private readonly random: () => number;
  private readonly plan = new Timeline();
  private arcs: Arc[] = [];
  private events: MatchEvent[] = [];
  private phase: 'waiting' | 'serving' | 'rally' | 'ended' | 'paused' = 'waiting';
  private second = false;
  private balls = 0;

  constructor({ gamesToWin = 3, firstServer = 1, computer = {}, random = Math.random }: MatchOptions = {}) {
    this.score = new Score(gamesToWin, firstServer);
    this.random = random;
    const side = (player: Player): OnCourt => ({ runner: new Runner(), judge: new BallJudge(), leftHanded: false, coming: null, computer: computer[player] ?? null });
    this.sides = { 1: side(1), 2: side(2) };
  }

  start(now: number): void { this.ready(now, false); }

  setPlayer(player: Player, { leftHanded, screenDelay }: { leftHanded?: boolean; screenDelay?: number }): void {
    const side = this.sides[player];
    if (leftHanded !== undefined) side.leftHanded = leftHanded;
    // The computer needs no screen.
    if (screenDelay !== undefined && !side.computer) side.judge.screenDelay = screenDelay;
  }
  isLeftHanded(player: Player): boolean { return this.sides[player].leftHanded; }
  isComputer(player: Player): boolean { return this.sides[player].computer !== null; }

  /** Stops play, such as when a phone disconnects. The point is played again from its first serve. */
  pause(): void {
    if (this.score.winner) return;
    this.stopBall();
    this.arcs = [];
    this.phase = 'paused';
  }
  resume(now: number): void { if (this.phase === 'paused') this.ready(now, false); }
  get paused(): boolean { return this.phase === 'paused'; }

  update(now: number): MatchEvent[] {
    this.plan.run(now);
    for (const player of [1, 2] as const) if (this.sides[player].judge.missed(now).length) this.missed(player, now);
    return this.events.splice(0);
  }

  ball(now: number): Spot | null {
    return along(this.arcs, now);
  }
  /** Where a player is, as seen from their own end. */
  place(player: Player, now: number): Place { return this.sides[player].runner.at(now); }
  /** The ball a player should hit next, as seen from their own end. */
  coming(player: Player): Coming | null { return this.sides[player].coming; }
  isServing(player: Player): boolean { return this.phase === 'serving' && this.score.server === player; }

  /**
   * A player's swing at this moment. Returns null if it hit no ball. `aim` says where the swing was aimed, -1 for far left
   * and 1 for far right, given its side and timing error. Without it, or if it returns null, timing alone decides.
   */
  swing(player: Player, at: number, power: number, aim?: (side: Side, error: number) => number | null): Judged | null {
    const me = this.sides[player], { coming } = me, judged = me.judge.swing(at);
    if (!judged || !coming) return null;
    const now = this.ball(at), from = now ? this.seenBy(player, now) : coming.spot;
    me.coming = null;
    // What was planned for a ball that went past no longer happens.
    this.plan.clear();
    this.arcs = this.arcs.filter((a) => a.at <= at);
    this.strokes++;
    const aimed = aim?.(coming.side, judged.error) ?? null;
    if (this.phase === 'serving') this.serve(player, at, from, judged.error, power, aimed);
    else this.shoot(player, at, from, coming.side, judged.error, power, aimed);
    return judged;
  }

  private seenBy(player: Player, spot: Spot): Spot { return player === 1 ? spot : turn(spot); }
  private asSeenBy(player: Player, arc: Arc): Arc { return player === 1 ? arc : turnArc(arc); }

  private ready(now: number, second: boolean): void {
    const { server, fromRight } = this.score, half = fromRight ? 1 : -1;
    this.stopBall();
    this.phase = 'waiting';
    this.second = second;
    this.strokes = 0;
    this.sides[server].runner.goTo(now, { x: half * 0.9, z: 12.3 });
    this.sides[other(server)].runner.goTo(now, { x: half * 1.7, z: 13 });
    this.events.push({ type: 'ready', server, second });
    const at = now + (second ? SERVE.secondWait : SERVE.wait);
    this.plan.add(at, () => this.toss(at));
  }

  private toss(at: number): void {
    const { server } = this.score, me = this.sides[server], { x, z } = me.runner.at(at), hand = me.leftHanded ? -1 : 1;
    const spot = { x: x + 0.3 * hand, y: SERVE.height, z: z - 0.4 }, arrival = at + SERVE.toss;
    this.phase = 'serving';
    this.arcs = [this.asSeenBy(server, throwTo(at, { ...spot, y: 1.2 }, spot, SERVE.toss / 1000))];
    this.expect(server, { side: 'forehand', arrival, spot }, 0);
  }

  /** Tells a player that a ball is coming. The computer decides at once what it will do. */
  private expect(player: Player, { side, arrival, spot }: Coming, run: number): void {
    const me = this.sides[player], serving = this.phase === 'serving';
    me.coming = { side, arrival, spot };
    me.judge.add({ id: ++this.balls, arrival });
    this.events.push({ type: 'coming', player, side, arrival, serving });
    if (!me.computer) return;
    const opponent = -this.sides[other(player)].runner.at(arrival).x;
    const { error, power } = chooseSwing(me.computer, { out: outward(side, me.leftHanded), run, opponent, serving }, this.random), at = arrival + error;
    this.plan.add(at - 90, () => this.events.push({ type: 'swing starts', player }));
    if (wouldHit(error)) this.plan.add(at, () => {
      const judged = this.swing(player, at, power);
      if (judged) this.events.push({ type: 'hit', player, at, power, verdict: judged.verdict, error: judged.error });
    });
  }

  private serve(player: Player, at: number, from: Spot, error: number, power: number, aim: number | null): void {
    const half = this.score.fromRight ? 1 : -1, hand = this.sides[player].leftHanded ? -1 : 1;
    // Into the box across the court. Perfect timing finds its middle; about 114 ms off misses it. Kinder than a rally
    // shot, since people swing earlier at a tossed ball: the owner by about 43 ms.
    const x = -half * (COURT.halfWidth / 2) + (aim === null ? -hand * aimOf(error) * 2.2 : aim * 1.45 - hand * aimOf(error) * 0.75), z = -(4.5 + 1.3 * power + 2.5 * wildness(error, power));
    const across = -x * half, good = across > -BALL && across < COURT.halfWidth + BALL && -z < SERVE.box + BALL;
    if (power < 0.5 && Math.abs(error) > 105) this.hitNet(player, at, from, x, (hits) => this.fault(player, 'net', hits));
    else this.send(player, at, from, { x, z }, 1.12 - 0.27 * power, 0, good, (lands) => this.fault(player, 'out', lands));
  }

  private shoot(player: Player, at: number, from: Spot, side: Side, error: number, power: number, aim: number | null): void {
    const me = this.sides[player], out = outward(side, me.leftHanded), { x, z, intoNet } = aim === null ? aimShot(out, error, power) : aimSwing(aim, out, error, power);
    me.runner.goTo(at + RUN.reaction, { x: 0, z: 13 });
    if (intoNet) this.hitNet(player, at, from, x, (hits) => this.point(other(player), 'net', hits));
    else this.send(player, at, from, { x, z }, (1.43 - 0.45 * power) * (Math.abs(error) <= TIMING.perfect ? 0.95 : 1), 4 * power, isIn(x, z), (lands) => this.point(other(player), 'out', lands));
  }

  /** The ball flies to `land`. If that is good the other player runs for it; if not, `lost` happens when it lands. */
  private send(player: Player, at: number, from: Spot, land: Place, seconds: number, spin: number, good: boolean, lost: (at: number) => void): void {
    const { arc, lands, after } = strike(at, from, land, seconds, spin), them = other(player), serve = this.phase === 'serving';
    this.arcs.push(this.asSeenBy(player, arc), this.asSeenBy(player, after));
    this.phase = 'rally';
    this.bounceAt(player, lands, { ...land, y: BALL }, good);
    this.dribble(player, after);
    if (serve) this.sides[player].runner.goTo(at + RUN.reaction, { x: 0, z: 13 });
    if (!good) return void this.plan.add(lands, () => lost(lands));
    const { runner, leftHanded } = this.sides[them], start = at + RUN.reaction, me = runner.at(start), theirs = turnArc(after);
    const met = meet(theirs, me, leftHanded, start);
    if (met) {
      runner.goTo(start, met.stand, met.arrival - RUN.early);
      this.expect(them, met, Math.hypot(met.stand.x - me.x, met.stand.z - me.z));
      return;
    }
    // Out of reach. They run for it anyway.
    const chase = position(theirs, lands + 450), again = landsAgain(after);
    runner.goTo(start, { x: chase.x - Math.sign(chase.x - me.x) * 1.3, z: Math.min(15, chase.z) }, again + 200);
    this.plan.add(again, () => this.point(player, serve ? 'ace' : 'winner', again));
  }

  private hitNet(player: Player, at: number, from: Spot, x: number, lost: (at: number) => void): void {
    const { arcs, hits, spot, ground } = strikeNet(at, from, x);
    this.phase = 'rally';
    this.arcs.push(...arcs.map((a) => this.asSeenBy(player, a)));
    this.plan.add(hits, () => { this.events.push({ type: 'net', at: hits, spot: this.seenBy(player, spot) }); lost(hits); });
    this.bounceAt(player, ground, { ...spot, y: BALL }, true);
    this.dribble(player, arcs[2]);
  }

  private bounceAt(player: Player, at: number, spot: Spot, good: boolean): void {
    this.plan.add(at, () => this.events.push({ type: 'bounce', at, spot: this.seenBy(player, spot), good }));
  }
  private dribble(player: Player, after: Arc): void {
    for (const arc of dribble(after)) {
      this.arcs.push(this.asSeenBy(player, arc));
      if (Math.abs(arc.from.z) < COURT.halfLength + 8) this.bounceAt(player, arc.at, arc.from, true);
    }
  }

  private missed(player: Player, now: number): void {
    this.sides[player].coming = null;
    if (this.phase === 'serving') {
      // Letting the toss drop costs nothing.
      this.arcs = [];
      this.events.push({ type: 'toss again', server: player });
      this.phase = 'waiting';
      this.plan.add(now + SERVE.tossAgain, () => this.toss(now + SERVE.tossAgain));
    } else this.point(other(player), this.strokes === 1 ? 'ace' : 'miss', now);
  }

  private fault(server: Player, into: 'net' | 'out', when: number): void {
    if (this.second) return this.point(other(server), 'double fault', when);
    this.events.push({ type: 'fault', server, into });
    this.phase = 'waiting';
    this.plan.add(when + 1100, () => this.ready(when + 1100, true));
  }

  private point(winner: Player, reason: Reason, when: number): void {
    if (this.phase === 'ended' || this.phase === 'paused') return;
    for (const side of [this.sides[1], this.sides[2]]) { side.coming = null; side.judge.clear(); }
    const { strokes } = this, result = this.score.point(winner);
    this.events.push({ type: 'point', winner, reason, strokes, result });
    this.phase = result === 'match' ? 'ended' : 'waiting';
    if (result === 'match') return;
    const next = when + (result === 'game' ? PAUSE.game : PAUSE.point);
    this.plan.add(next, () => this.ready(next, false));
  }

  private stopBall(): void {
    this.plan.clear();
    for (const side of [this.sides[1], this.sides[2]]) { side.coming = null; side.judge.clear(); }
  }
}
