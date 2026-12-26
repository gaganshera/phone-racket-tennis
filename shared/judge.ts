/** First guesses, in milliseconds. */
export const TIMING = {
  /** A hit counts within this much of the ball's arrival. */
  window: 120,
  perfect: 40,
  /** How long after the last chance to hit before calling a miss, so a late message still counts. */
  wait: 100,
} as const;

export type Verdict = 'perfect' | 'early' | 'late';
export interface Ball { id: number; arrival: number }
export interface Judged { ball: Ball; verdict: Verdict; /** Milliseconds from perfect; below 0 is early. */ error: number }

/** One player's balls. Judged by when the swing happened, never by when we heard about it. */
export class BallJudge {
  /** How long the screen takes to show a picture. The same for both players. */
  screenDelay = 0;
  private waiting: Ball[] = [];

  add(ball: Ball): void { this.waiting.push(ball); }
  clear(): void { this.waiting = []; }

  /** The ball this swing hit, or null if it hit none. */
  swing(at: number): Judged | null {
    let best: Judged | null = null;
    for (const ball of this.waiting) {
      const error = at - ball.arrival - this.screenDelay;
      if (Math.abs(error) > TIMING.window || (best && Math.abs(error) >= Math.abs(best.error))) continue;
      best = { ball, error, verdict: Math.abs(error) <= TIMING.perfect ? 'perfect' : error < 0 ? 'early' : 'late' };
    }
    if (best) this.waiting = this.waiting.filter((ball) => ball !== best.ball);
    return best;
  }

  /** Balls that can no longer be hit. */
  missed(now: number): Ball[] {
    const gone = (ball: Ball) => now > ball.arrival + this.screenDelay + TIMING.window + TIMING.wait;
    const missed = this.waiting.filter(gone);
    if (missed.length) this.waiting = this.waiting.filter((ball) => !gone(ball));
    return missed;
  }
}

/** Early goes cross-court (1), late goes down the line (-1). */
export const aimOf = (error: number) => Math.max(-1, Math.min(1, -error / TIMING.window));
