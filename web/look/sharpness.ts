/** Loading causes stutters that say nothing about how fast the computer is. */
const WARM_UP = 4;
const LEAST = 0.55;
const STEP = 0.85;

/**
 * Picks how sharp to draw: lower when the computer can't keep up with its screen, back up again when it can. From Phantom
 * Wheel, but it learns the screen's own pace first, since a 120 Hz screen should stay at 120.
 */
export class Sharpness {
  value = 1;
  private pace = 1 / 60;
  /** The quickest steady pace seen so far, in seconds per picture. */
  private best = 1 / 60;
  private running = 0;
  private sinceChange = 0;
  /** Seconds of smooth running before trying a sharper picture. Doubles each time that turns out too much. */
  private patience = 6;
  private raised = false;

  /** Call once per picture. Returns true when the sharpness changed. */
  update(dt: number): boolean {
    this.running += dt;
    // One long pause, such as switching tabs, counts no more than a slow picture.
    this.pace += (Math.min(dt, 0.034) - this.pace) * 0.02;
    if (this.running < WARM_UP) return false;
    this.best = Math.max(1 / 125, Math.min(this.best, this.pace));
    this.sinceChange += dt;
    if (this.pace > this.best * 1.17 && this.sinceChange > 2.5 && this.value > LEAST) {
      if (this.raised) this.patience = Math.min(600, this.patience * 2);
      return this.change(this.value * STEP, false);
    }
    if (this.value < 1 && this.pace < this.best * 1.06 && this.sinceChange > this.patience) return this.change(Math.min(1, this.value / STEP), true);
    return false;
  }

  private change(value: number, raised: boolean): boolean {
    this.value = value;
    this.raised = raised;
    this.sinceChange = 0;
    this.pace = this.best;
    return true;
  }
}
