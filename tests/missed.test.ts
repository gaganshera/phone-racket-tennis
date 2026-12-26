import { describe, expect, it } from 'vitest';
import type { Coming } from '../shared/strokes.ts';
import { whyMissed } from '../web/missed.ts';

const ball: Coming = { side: 'forehand', arrival: 10_000, spot: { x: 0, y: 1, z: 13 } };
describe('why a ball was missed', () => {
  it.each([
    [9_850, 0, 'You swung 150 ms early'], [10_200, 0, 'You swung 200 ms late'], [0, 0, 'No swing seen'],
    [0, 10_070, 'You swung a backhand. It needed a forehand'],
    // A backswing looks like a swing the other way. The real swing after it is what counts.
    [10_150, 9_800, 'You swung 150 ms late'], [0, 9_400, 'No swing seen'],
  ])('swing at %i, other way at %i: %s', (swing, otherWay, why) => { expect(whyMissed(ball, swing, otherWay)).toBe(why); });
  it('works for backhands', () => { expect(whyMissed({ ...ball, side: 'backhand' }, 0, 10_000)).toContain('needed a backhand'); });
});
