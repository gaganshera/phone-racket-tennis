/** Game sounds, made on the spot so nothing has to load. */
export class Sound {
  private context: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  private out: AudioNode | null = null;

  /** Browsers allow sound only after a click. Call this from one. */
  wake(): void {
    if (!this.context) {
      const context = new AudioContext({ latencyHint: 'interactive' });
      this.noise = context.createBuffer(1, context.sampleRate / 4, context.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      this.out = new DynamicsCompressorNode(context, { threshold: -8, ratio: 8 });
      this.out.connect(context.destination);
      this.context = context;
    }
    void this.context.resume();
  }

  /** Strings meeting ball: a short crack over a falling note. Harder hits are louder and brighter. Left ear for Red, right for Blue. */
  hit(power: number, perfect: boolean, pan: number): void {
    const loud = 0.35 + 0.6 * power;
    this.burst(1400 + 2600 * power, 0.035, loud * 0.8, pan);
    this.note(perfect ? 640 : 460, 210, 0.13, loud, pan);
    if (perfect) this.note(1280, 1180, 0.22, 0.1, pan);
  }
  bounce(pan: number): void { this.note(190, 90, 0.07, 0.25, pan); }
  /** The ball against the practice wall: duller than a racket. */
  wall(): void { this.burst(420, 0.07, 0.35, 0); this.note(150, 70, 0.1, 0.35, 0); }
  /** A swing through empty air. */
  whoosh(pan: number): void { this.burst(700, 0.16, 0.16, pan); }
  /** Two notes at the end of a point: rising for a point won, falling for one lost. */
  point(won: boolean): void {
    this.note(won ? 523 : 392, won ? 523 : 392, 0.16, 0.22, 0);
    setTimeout(() => this.note(won ? 784 : 294, won ? 784 : 294, 0.3, 0.22, 0), 130);
  }
  beep(high = false): void { this.note(high ? 1320 : 880, high ? 1320 : 880, 0.09, 0.4, 0); }

  private shape(length: number, loud: number, pan: number): { gain: GainNode; now: number } {
    const context = this.context!, now = context.currentTime, gain = context.createGain();
    gain.gain.setValueAtTime(loud, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + length);
    gain.connect(new StereoPannerNode(context, { pan })).connect(this.out!);
    return { gain, now };
  }
  private note(from: number, to: number, length: number, loud: number, pan: number): void {
    if (!this.context) return;
    const { gain, now } = this.shape(length, loud, pan), tone = this.context.createOscillator();
    tone.frequency.setValueAtTime(from, now);
    tone.frequency.exponentialRampToValueAtTime(to, now + length);
    tone.connect(gain);
    tone.start(now);
    tone.stop(now + length);
  }
  private burst(pitch: number, length: number, loud: number, pan: number): void {
    if (!this.context) return;
    const { gain, now } = this.shape(length, loud, pan);
    const source = new AudioBufferSourceNode(this.context, { buffer: this.noise });
    source.connect(new BiquadFilterNode(this.context, { type: 'bandpass', frequency: pitch, Q: 0.7 })).connect(gain);
    source.start(now, Math.random() * 0.05);
    source.stop(now + length);
  }
}
