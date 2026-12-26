import { settings } from './settings.ts';

const RATE = 48_000;
type Tune = 'menu' | 'win' | null;
const TUNES = { menu: { file: 'cool-highway', level: 0.34, loop: true }, win: { file: 'result-win', level: 0.5, loop: false } } as const;

/** Fills a buffer sample by sample. */
function make(seconds: number, channels: number, fill: (data: Float32Array, channel: number) => void): AudioBuffer {
  const buffer = new AudioBuffer({ length: Math.round(seconds * RATE), numberOfChannels: channels, sampleRate: RATE });
  for (let c = 0; c < channels; c++) fill(buffer.getChannelData(c), c);
  return buffer;
}
const hiss = (seconds: number) => make(seconds, 1, (data) => { for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1; });

/** Many pairs of hands, each at its own pace. It repeats without a gap. */
const clapping = () => make(4, 2, (data) => {
  for (let person = 0; person < 70; person++) {
    const pace = 0.21 + Math.random() * 0.1, pitch = 900 + Math.random() * 1500, loud = 0.05 + Math.random() ** 3 * 0.26;
    for (let t = Math.random() * pace; t < 4; t += pace * (0.92 + Math.random() * 0.16)) {
      const from = Math.floor(t * RATE);
      let low = 0, band = 0;
      for (let i = 0; i < 1100; i++) {
        // A clap: a snap of noise through one sharp resonance.
        const noise = (Math.random() * 2 - 1) * Math.exp(-i / 190), f = (2 * Math.PI * pitch) / RATE;
        low += f * band;
        band += f * (noise - low - 0.55 * band);
        data[(from + i) % data.length] += band * loud;
      }
    }
  }
});
/** The echo of an open stadium: a few early slaps, then a soft tail. */
const echo = () => make(1.3, 2, (data, channel) => {
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (RATE * 0.23)) * 0.32;
  for (const [ms, loud] of [[31, 0.8], [47, 0.55], [74, 0.45], [103, 0.3]]) data[Math.floor(((ms + channel * 5) / 1000) * RATE)] += loud;
});

/** All the game's sounds. Everything but the music is made on the spot, so nothing has to load. */
export class Sound {
  private context: AudioContext | null = null;
  private out!: GainNode;
  /** The last step before the speakers. The sound check listens here. */
  last!: DynamicsCompressorNode;
  private wet!: GainNode;
  private crowdLevel!: GainNode;
  private applause!: GainNode;
  private roar!: GainNode;
  private noise!: AudioBuffer;
  private wanted: Tune = null;
  private readonly players = new Map<Exclude<Tune, null>, HTMLAudioElement>();
  private inside = false;

  /** Browsers allow sound only after a click. Call this from one. */
  wake(): void {
    if (!this.context) this.build();
    if (this.context!.state !== 'running') void this.context!.resume();
    this.playTune();
  }

  private build(): void {
    const context = new AudioContext({ latencyHint: 'interactive', sampleRate: RATE });
    this.context = context;
    const limiter = new DynamicsCompressorNode(context, { threshold: -7, knee: 6, ratio: 10, attack: 0.002, release: 0.14 });
    limiter.connect(context.destination);
    this.last = limiter;
    this.out = new GainNode(context);
    this.out.connect(limiter);
    this.wet = new GainNode(context, { gain: 0.34 });
    this.wet.connect(new ConvolverNode(context, { buffer: echo() })).connect(limiter);
    this.noise = hiss(2);
    // The crowd: a low murmur, clapping, and a roar for the big moments.
    this.crowdLevel = new GainNode(context, { gain: this.inside ? 1 : 0 });
    this.crowdLevel.connect(limiter);
    const loop = (buffer: AudioBuffer, ...chain: AudioNode[]) => {
      const source = new AudioBufferSourceNode(context, { buffer, loop: true });
      chain.reduce((from: AudioNode, to) => from.connect(to), source).connect(this.crowdLevel);
      source.start(0, Math.random() * buffer.duration);
    };
    const drift = new GainNode(context, { gain: 0.05 }), wave = new OscillatorNode(context, { frequency: 0.13 }), depth = new GainNode(context, { gain: 0.016 });
    wave.connect(depth).connect(drift.gain);
    wave.start();
    loop(hiss(3.1), new BiquadFilterNode(context, { type: 'bandpass', frequency: 420, Q: 0.8 }), new BiquadFilterNode(context, { type: 'lowpass', frequency: 1300 }), drift);
    this.applause = new GainNode(context, { gain: 0 });
    loop(clapping(), this.applause);
    this.roar = new GainNode(context, { gain: 0 });
    for (const [frequency, Q, gain] of [[620, 3.2, 1], [1080, 4, 0.7], [2500, 3, 0.25]]) loop(hiss(2.3), new BiquadFilterNode(context, { type: 'bandpass', frequency, Q }), new GainNode(context, { gain }), this.roar);
  }

  /** Strings on ball: a crack, a body that drops in pitch and a short ring. Harder hits are louder and brighter. Left ear for Red, right for Blue. */
  hit(power: number, perfect: boolean, pan: number): void {
    const loud = 0.2 + 0.68 * power;
    this.burst(2100 + 2300 * power, 0.028, loud * 0.95, pan, 0.6);
    this.burst(760, 0.05, loud * 0.6, pan, 0.8);
    this.note(perfect ? 560 : 470, 190, 0.1, loud * 0.95, pan);
    this.note(1130, 1090, 0.07, loud * 0.16, pan);
    if (perfect) { this.note(1720, 1700, 0.24, 0.1, pan); this.note(2580, 2570, 0.18, 0.045, pan); }
  }
  bounce(pan: number): void { this.note(215, 85, 0.075, 0.34, pan); this.burst(900, 0.022, 0.13, pan, 0.7); }
  /** The ball against the practice wall: duller than a racket. */
  wall(): void { this.burst(420, 0.07, 0.42, 0, 0.7); this.note(150, 68, 0.11, 0.42, 0); }
  /** A swing through empty air. */
  whoosh(pan: number): void { this.burst(620, 0.17, 0.5, pan, 0.9, 1700); }
  beep(high = false): void { this.note(high ? 1320 : 880, high ? 1320 : 880, 0.09, 0.4, 0); }

  /** Whether the stadium can be heard. */
  crowd(present: boolean): void {
    this.inside = present;
    if (this.context) this.crowdLevel.gain.setTargetAtTime(present ? 1 : 0, this.context.currentTime, 0.5);
  }
  /** Clapping, and for big moments a roar. 1 is a game won, more is the match. */
  cheer(amount: number): void {
    if (!this.context) return;
    const now = this.context.currentTime, long = 0.7 + amount * 1.5;
    for (const [part, level, rise] of [[this.applause, 0.2 + 0.35 * Math.min(1.4, amount), 0.12], [this.roar, 0.26 * Math.max(0, amount - 0.55), 0.2]] as const) {
      part.gain.cancelScheduledValues(now);
      part.gain.setTargetAtTime(level, now, rise);
      part.gain.setTargetAtTime(0, now + long, 0.55 + amount * 0.3);
    }
  }

  /** The umpire calls the score, in the Mac's own voice. */
  say(text: string): void {
    if (!settings.umpire() || !('speechSynthesis' in window) || !this.context) return;
    const voices = speechSynthesis.getVoices(), words = new SpeechSynthesisUtterance(text);
    words.voice = voices.find((v) => v.name.startsWith('Daniel')) ?? voices.find((v) => v.lang === 'en-GB') ?? null;
    words.lang = 'en-GB';
    words.rate = 1.02;
    words.pitch = 0.9;
    words.volume = 0.75;
    speechSynthesis.cancel();
    speechSynthesis.speak(words);
  }

  /** Chooses the music. It fades, so changing pages never cuts it off. */
  music(tune: Tune): void {
    this.wanted = tune;
    if (this.context) this.playTune();
  }
  private playTune(): void {
    const wanted = settings.music() ? this.wanted : null;
    if (wanted && !this.players.has(wanted)) {
      const player = new Audio(`./music/${TUNES[wanted].file}.mp3`);
      player.loop = TUNES[wanted].loop;
      player.volume = 0;
      this.players.set(wanted, player);
    }
    for (const [name, player] of this.players) {
      const on = name === wanted;
      if (on && player.paused) { if (name === 'win') player.currentTime = 0; void player.play().catch(() => {}); }
      this.fade(player, on ? TUNES[name].level : 0);
    }
  }
  private readonly fades = new Map<HTMLAudioElement, number>();
  private fade(player: HTMLAudioElement, to: number): void {
    clearInterval(this.fades.get(player));
    const id = window.setInterval(() => {
      const step = to - player.volume;
      if (Math.abs(step) < 0.02) { player.volume = to; if (!to) player.pause(); clearInterval(id); } else player.volume = Math.max(0, Math.min(1, player.volume + step * 0.14));
    }, 40);
    this.fades.set(player, id);
  }

  private shape(length: number, loud: number, pan: number): { gain: GainNode; now: number } {
    const context = this.context!, now = context.currentTime, gain = context.createGain(), panner = new StereoPannerNode(context, { pan });
    gain.gain.setValueAtTime(loud, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + length);
    gain.connect(panner);
    panner.connect(this.out);
    panner.connect(this.wet);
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
  private burst(pitch: number, length: number, loud: number, pan: number, Q: number, slideTo = pitch): void {
    if (!this.context) return;
    const { gain, now } = this.shape(length, loud, pan), source = new AudioBufferSourceNode(this.context, { buffer: this.noise });
    const band = new BiquadFilterNode(this.context, { type: 'bandpass', frequency: pitch, Q });
    band.frequency.exponentialRampToValueAtTime(slideTo, now + length);
    source.connect(band).connect(gain);
    source.start(now, Math.random() * 1.5);
    source.stop(now + length);
  }
}

const WORDS: Record<string, string> = { 0: 'love', 15: 'fifteen', 30: 'thirty', 40: 'forty' };
/** Turns a call such as 15–0 into what an umpire says. */
export function spoken(call: string): string {
  return call.replace(/(\d+) all/, (_, n: string) => `${WORDS[n] ?? n} all`).replace(/(\d+)–(\d+)/, (_, a: string, b: string) => (WORDS[a] && WORDS[b] ? `${WORDS[a]}, ${WORDS[b]}` : `${a}, ${b}`));
}
