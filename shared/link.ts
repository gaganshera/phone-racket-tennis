import type { Shape } from './aim.ts';
import type { Verdict } from './judge.ts';
import type { PhoneInfo, Player, Reading } from './messages.ts';
import type { Side } from './swing.ts';

/** Messages between the Node program and the page. Times are Node's, in milliseconds. */
export interface PhoneView {
  player: Player; device: number; info: PhoneInfo; connected: boolean; readingsPerSecond: number;
  roundTrip: number | null; drift: number; clockReady: boolean; missing: number; longestGap: number; longGaps: number;
  correction: { milliseconds: number; speed: number };
}
export interface Hit {
  player: Player; device: number; swing: number; at: number; heardAt: number;
  /** Degrees per second. */
  speed: number;
  /** 0 to 1, on one scale for both players. */
  power: number;
  /** Extra milliseconds spent making sure the fastest moment had passed. */
  confirming: number; beyondLimit: boolean;
  /** What the swing looked like, for aiming by swing. */
  shape: Shape | null;
}
export type ToPage =
  | { type: 'clock'; id: number; time: number }
  | { type: 'refresh' }
  | { type: 'phones'; phones: PhoneView[] }
  | { type: 'live'; player: Player; reading: Reading }
  | { type: 'start'; player: Player; swing: number; at: number }
  | { type: 'cancel'; player: Player; swing: number }
  | ({ type: 'hit' } & Hit)
  | { type: 'knock'; player: Player; at: number; heardAt: number }
  | { type: 'other way'; player: Player; at: number };
/** A swing, or a ball nobody hit: then `at` is when the ball arrived, and `swing` is 0. `at` is Node's time. */
export interface SwingResult { player: Player; swing: number; at: number; verdict: Verdict | 'no ball' | 'miss' | 'no page'; error: number | null; power: number; speed: number; side: Side; leftHanded: boolean; during: string; /** The swing was a serve. */ serving?: boolean; /** Where it was meant to go, in aim practice: -1 left, 1 right. */ target?: number; /** Where aiming by swing sent it. */ aim?: number; /** Milliseconds from the hit to the Mac knowing of it. */ heardAfter?: number }
/** How a point ended, to tune the match on real play. */
export interface PointResult { opponent: string; winner: string; reason: string; strokes: number; server: string; games: string; result: string }
export type ToServer =
  | { type: 'clock'; id: number }
  | { type: 'settings'; player: Player; side: Side; leftHanded: boolean }
  | { type: 'buzz'; player: Player; milliseconds: number; strength: number }
  | { type: 'result'; result: SwingResult }
  | { type: 'playing'; player: Player; on: boolean; where: string }
  | { type: 'point'; point: PointResult }
  | { type: 'reset gaps' }
  | { type: 'correct'; device: number; milliseconds: number; speed: number };
export interface Info { address: string; udpPort: number; webPort: number; hasApp: boolean; appLink: string; appCode: string; players: Record<Player, { link: string; typed: string; code: string }> }
