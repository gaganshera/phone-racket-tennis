import type { Player } from './messages.ts';

export const other = (player: Player): Player => (player === 1 ? 2 : 1);
const NAMES = { 1: 'Red', 2: 'Blue' } as const;
const CALLS = ['0', '15', '30', '40'];
/** Points needed in a tie-break, two ahead. */
const TIE_BREAK = 5;

export type Pair = Record<Player, number>;

/** Tennis scoring for a short match: first to a few games, with a tie-break if both are one game away. */
export class Score {
  readonly games: Pair = { 1: 0, 2: 0 };
  points: Pair = { 1: 0, 2: 0 };
  winner: Player | null = null;
  readonly gamesToWin: number;
  private gameServer: Player;

  constructor(gamesToWin = 3, firstServer: Player = 1) {
    this.gamesToWin = gamesToWin;
    this.gameServer = firstServer;
  }

  get tieBreak(): boolean { return this.gamesToWin > 1 && this.games[1] === this.gamesToWin - 1 && this.games[2] === this.gamesToWin - 1; }
  private get played(): number { return this.points[1] + this.points[2]; }

  /** In a tie-break the serve changes after the first point, then after every two. */
  get server(): Player { return this.tieBreak && ((this.played + 1) >> 1) % 2 === 1 ? other(this.gameServer) : this.gameServer; }
  /** The server stands on their right for the first point of a game, then changes side every point. */
  get fromRight(): boolean { return this.played % 2 === 0; }

  point(winner: Player): 'point' | 'game' | 'match' {
    const loser = other(winner), needed = this.tieBreak ? TIE_BREAK : 4;
    this.points[winner]++;
    if (this.points[winner] < needed || this.points[winner] - this.points[loser] < 2) return 'point';
    this.games[winner]++;
    this.points = { 1: 0, 2: 0 };
    this.gameServer = other(this.gameServer);
    if (this.games[winner] < this.gamesToWin) return 'game';
    this.winner = winner;
    return 'match';
  }

  /** What to show for one player, such as 40 or Ad. */
  shown(player: Player): string {
    const mine = this.points[player], theirs = this.points[other(player)];
    if (this.tieBreak) return String(mine);
    if (mine < 4 && theirs < 4 && !(mine === 3 && theirs === 3)) return CALLS[mine];
    return mine > theirs ? 'Ad' : mine === theirs ? '40' : '';
  }

  /** What an umpire would say. The server's points come first. */
  get call(): string { return this.said(NAMES); }
  said(names: Record<Player, string>): string {
    const { server } = this, a = this.points[server], b = this.points[other(server)];
    if (this.tieBreak) return a === b ? `${a} all` : `${Math.max(a, b)}–${Math.min(a, b)} ${names[a > b ? server : other(server)]}`;
    if (a === 0 && b === 0) return '';
    if (a >= 3 && b >= 3) return a === b ? 'Deuce' : `Advantage ${names[a > b ? server : other(server)]}`;
    return a === b ? `${CALLS[a]} all` : `${CALLS[a]}–${CALLS[b]}`;
  }
}
