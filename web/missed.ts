import type { Coming } from '../shared/strokes.ts';
import { offBy } from './dom.ts';

/** A swing this close to a missed ball was probably meant for it, in milliseconds. */
const MEANT_FOR = 900;
/** A swing the wrong way must be closer, or a backswing would look like one. */
const WRONG_WAY = 250;

/** Why a ball was missed. The times are of the last swing, and of the last one the other way. */
export function whyMissed(ball: Coming, swungAt: number, otherWayAt: number): string {
  if (Math.abs(otherWayAt - ball.arrival) < WRONG_WAY && Math.abs(swungAt - ball.arrival) > WRONG_WAY) {
    return ball.side === 'forehand' ? 'You swung a backhand. It needed a forehand' : 'You swung a forehand. It needed a backhand';
  }
  const off = swungAt - ball.arrival;
  return Math.abs(off) < MEANT_FOR ? `You swung ${offBy(off)}` : 'No swing seen';
}
