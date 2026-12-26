/** Remember the last this-many milliseconds of clock questions. */
const MEMORY = 30_000;
/** Keep only the quickest round trip in each stretch this long. */
const STRETCH = 1_000;
/** Phone clocks usually run fast or slow by no more than about 50 parts in a million. */
const USUAL_DRIFT = 5e-5;
/** How far off a perfect round trip may still be, in milliseconds. */
const BEST_ERROR = 0.3;

interface Sample { at: number; ahead: number; roundTrip: number }

/**
 * Works out what another device's clock says at any moment of ours. Ask it for its time and pass the answer to `add`.
 * Quick round trips are trusted most, since a delay on one leg only can mislead by up to half its length.
 */
export class ClockMatcher {
  private samples: Sample[] = [];
  private count = 0;
  private centre = 0;
  /** How far their clock is ahead of ours at `centre`, and how much that grows per millisecond. */
  private ahead = 0;
  private drift = 0;

  /** All in milliseconds: when we asked, what they answered, and when the answer arrived. */
  add(asked: number, theirs: number, arrived: number): void {
    const roundTrip = arrived - asked;
    if (!(roundTrip >= 0)) return;
    const sample = { at: (asked + arrived) / 2, ahead: theirs - (asked + arrived) / 2, roundTrip };
    this.count++;
    const stretch = Math.floor(sample.at / STRETCH);
    const same = this.samples.findIndex((s) => Math.floor(s.at / STRETCH) === stretch);
    if (same < 0) this.samples.push(sample);
    else if (roundTrip < this.samples[same].roundTrip) this.samples[same] = sample;
    this.samples = this.samples.filter((s) => s.at > sample.at - MEMORY);
    this.fit();
  }

  get ready(): boolean { return this.count >= 5; }
  get quickestRoundTrip(): number { return Math.min(...this.samples.map((s) => s.roundTrip)); }
  get driftPerMillion(): number { return this.drift * 1e6; }

  /** Turns one of their times into ours. */
  toOurs(theirs: number): number {
    return (theirs - this.ahead + this.drift * this.centre) / (1 + this.drift);
  }

  /** Turns one of our times into theirs. */
  toTheirs(ours: number): number { return ours + this.ahead + this.drift * (ours - this.centre); }

  private fit(): void {
    const quickest = this.quickestRoundTrip;
    const weighted = this.samples.map((s) => ({ ...s, weight: 1 / (BEST_ERROR + s.roundTrip - quickest) ** 2 }));
    const total = weighted.reduce((sum, s) => sum + s.weight, 0);
    this.centre = weighted.reduce((sum, s) => sum + s.weight * s.at, 0) / total;
    // Measured from one sample, so huge clock values don't swallow the small differences.
    const base = this.samples[0].ahead;
    const mean = weighted.reduce((sum, s) => sum + s.weight * (s.ahead - base), 0) / total;
    this.ahead = base + mean;
    let spread = 1 / USUAL_DRIFT ** 2, slope = 0;
    for (const s of weighted) {
      const along = s.at - this.centre;
      spread += s.weight * along * along;
      slope += s.weight * along * (s.ahead - base - mean);
    }
    this.drift = slope / spread;
  }
}
