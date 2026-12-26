import { LEVELS } from '../shared/computer.ts';
import { Match } from '../shared/match.ts';
import type { Player } from '../shared/messages.ts';

import { HOME, turn, type Coming } from '../shared/strokes.ts';
import type { Side } from '../shared/swing.ts';
import type { WallRally } from '../shared/wall.ts';
import { getArena, PLAYERS, type Scene1 } from './look/arena.ts';

const waiting = (leftHanded = false): Scene1 => ({ ...HOME, leftHanded, coming: null, serving: false });

/** The computer plays itself, silently, behind the menu and the pages of information. */
let show: Match | null = null, lastShow = 0;
export function drawIdle(now: number): void {
  const arena = getArena(), level = { ...LEVELS.hard, spread: 34, running: 4 };
  // A new one after the last has been won, or after a while away.
  if (!show || show.score.winner || now - lastShow > 1000) { show = new Match({ computer: { 1: level, 2: level } }); show.start(now - 900); }
  lastShow = now;
  for (const event of show.update(now)) {
    if (event.type === 'swing starts') arena.startSwing(event.player, now, 90);
    else if (event.type === 'hit') { const spot = show.ball(event.at); if (spot) arena.hit(event.player, spot, event.power * 0.6, false, now); }
    else if (event.type === 'bounce' && Math.abs(event.spot.z) < 18) arena.effects.bounce(event.spot.x, event.spot.z, event.good, now);
    else if (event.type === 'point') { arena.stage.excite(0.6); if (event.result !== 'point') arena.setMood(event.winner, 'won'); }
    else if (event.type === 'ready') for (const player of PLAYERS) arena.setMood(player, 'play');
  }
  drawMatch(now, show, [1]);
}

export function drawMatch(now: number, match: Match, shown: readonly Player[]): void {
  const place = (player: Player): Scene1 => ({ ...match.place(player, now), leftHanded: match.isLeftHanded(player), coming: match.coming(player), serving: match.isServing(player) });
  getArena().draw(now, { 1: place(1), 2: place(2) }, match.ball(now), shown);
}

/** The wall is always at the far end, so either player stands at the near one. Their colour comes from who they are. */
export function drawWall(now: number, rally: Pick<WallRally, 'player' | 'ball' | 'coming' | 'leftHanded'>, player: Player, running: boolean): void {
  const arena = getArena(), me: Scene1 = { ...rally.player(now), leftHanded: rally.leftHanded, coming: running ? rally.coming : null, serving: false };
  const ball = running ? rally.ball(now) : null;
  arena.draw(now, { 1: player === 1 ? me : waiting(), 2: player === 2 ? me : waiting() }, ball && (player === 1 ? ball : turn(ball)), [player]);
}

/** Share of the flight at which the warm-up's ball bounces. */
export const BOUNCE_AT = 0.68;
const STAND = 12.6, FAR = -11.2, HEIGHT = 0.95, REACH = 0.95, LOW = 0.07;
interface Flight { at: number; length: number; height: number; toX: number; fromX: number }

/** The warm-up: each player has a ball machine of their own and never sees the other. */
export class WarmView {
  private readonly across: Record<Player, number> = { 1: REACH, 2: REACH };
  private readonly left: Record<Player, boolean> = { 1: false, 2: false };
  private readonly side: Record<Player, Side> = { 1: 'forehand', 2: 'forehand' };
  private readonly flights: Record<Player, Flight | null> = { 1: null, 2: null };

  setSide(player: Player, side: Side, leftHanded: boolean): void {
    this.side[player] = side;
    this.left[player] = leftHanded;
    this.across[player] = (side === 'forehand') !== leftHanded ? REACH : -REACH;
  }

  /** The ball leaves the racket. Early (aim 1) goes cross-court, late (aim -1) down the line. */
  hitBall(player: Player, at: number, aim: number, power: number, perfect: boolean, now: number): void {
    const x = this.across[player], spot = { x, y: HEIGHT, z: STAND };
    this.flights[player] = { at, length: 1250 - 650 * power, height: 2.6 - 1.5 * power, fromX: x, toX: -aim * Math.sign(x) * 3.2 };
    getArena().hit(player, player === 1 ? spot : turn(spot), power, perfect, now);
  }

  draw(now: number, arrivals: Record<Player, { arrival: number; flight: number } | null>): void {
    const arena = getArena(), scenes = {} as Record<Player, Scene1>;
    for (const player of PLAYERS) {
      const coming = arrivals[player], x = this.across[player], { coming: ball, returned } = arena.ownBalls[player], flight = this.flights[player];
      const put = (view: typeof ball, sx: number, sy: number, sz: number) => { const s = player === 1 ? { x: sx, y: sy, z: sz } : turn({ x: sx, y: sy, z: sz }); view.place(s.x, s.y, s.z, now); };
      const flown = flight ? (now - flight.at) / flight.length : Infinity;
      if (flight && flown < 1.25) {
        const t = Math.max(0, flown), y = t < 1 ? HEIGHT + (LOW - HEIGHT) * t + 4 * flight.height * t * (1 - t) : Math.sin((t - 1) * 4 * Math.PI) * 0.6 + LOW;
        put(returned, flight.fromX + (flight.toX - flight.fromX) * t, y, STAND + (FAR + 1.5 - STAND) * t);
      } else returned.hide();
      if (coming) {
        const along = 1 - (coming.arrival - now) / coming.flight, share = along < BOUNCE_AT ? along / BOUNCE_AT : (along - BOUNCE_AT) / (1 - BOUNCE_AT);
        const y = along < BOUNCE_AT ? 0.8 * (1 - share) + LOW * share + 6.8 * share * (1 - share) : Math.max(LOW, LOW + (HEIGHT - LOW) * (1.6 * share - 0.6 * share * share));
        put(ball, x * along, y, FAR + (STAND - FAR) * along);
      } else ball.hide();
      const next: Coming | null = coming && { side: this.side[player], arrival: coming.arrival, spot: { x, y: HEIGHT, z: STAND } };
      scenes[player] = { x: 0, z: STAND, leftHanded: this.left[player], coming: next, serving: false };
    }
    arena.draw(now, scenes, null, PLAYERS);
  }
}
