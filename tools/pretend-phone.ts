import { createSocket } from 'node:dgram';
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { decode, encode, Kind, READINGS_PER_MESSAGE, type Message, type Player, type Reading } from '../shared/messages.ts';
import type { Side } from '../shared/swing.ts';
import { HIT_AT, makeRest, makeSwing, randomFrom, STEP, type Swing } from './made-up-swings.ts';

export interface PretendOptions {
  port: number; key: string; player: Player; host?: string; device?: number;
  /** Milliseconds added to every message each way, then up to `jitter` more at random. */
  delay?: number; jitter?: number;
  /** Share of messages lost, 0 to 1. */
  loss?: number;
  /** This phone's clock: how far ahead in milliseconds, and how fast in parts per million. */
  clockAhead?: number; clockDrift?: number;
  range?: number; seed?: number; claim?: boolean;
}

/** Acts like a phone running the racket app, over real UDP, with whatever faults you ask for. */
export class PretendPhone {
  readonly buzzes: { id: number; milliseconds: number; strength: number; at: number }[] = [];
  accepted: boolean | null = null;
  private readonly options: Required<PretendOptions>;
  private readonly socket = createSocket('udp4');
  private readonly random: () => number;
  private readonly run = Math.floor(Math.random() * 0x10000);
  private readonly started = performance.now();
  private readonly timers = new Set<NodeJS.Timeout>();
  private loop?: NodeJS.Timeout;
  private count = 0;
  private recent: Reading[] = [];
  private queue: { from: number; readings: readonly Reading[] }[] = [];
  private readonly rest = makeRest(2000);

  constructor(options: PretendOptions) {
    this.options = {
      host: '127.0.0.1', device: 1000 + options.player, delay: 0, jitter: 0, loss: 0, clockAhead: 5_000_000, clockDrift: 0, range: 2000,
      seed: options.player, claim: false, ...options,
    };
    this.random = randomFrom(this.options.seed);
    this.socket.on('message', (bytes) => this.later(() => this.receive(bytes)));
    this.socket.on('error', () => {});
  }

  /** This phone's clock at one of our times. */
  clock(ours: number): number { return ours + this.options.clockAhead + (ours - this.started) * this.options.clockDrift * 1e-6; }

  start(): this {
    this.hello();
    this.loop = setInterval(() => this.tick(), 2);
    const hello = setInterval(() => this.hello(), 400);
    this.timers.add(hello);
    return this;
  }

  stop(): void {
    clearInterval(this.loop);
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    try { this.socket.close(); } catch { /* Already closed. */ }
  }

  /** Swings so that the hit comes at this moment of ours. Ask at least a second ahead. */
  swingAt(hit: number, swing: Swing = {}): void { this.play(makeSwing({ range: this.options.range, ...swing }, this.random), hit - HIT_AT - (swing.between ?? 0)); }

  /** Plays readings starting at this moment of ours. */
  play(readings: readonly Reading[], from = performance.now() + 20): void {
    const first = readings[0]?.t ?? 0;
    this.queue.push({ from, readings: readings.map((r) => ({ ...r, t: r.t - first })) });
  }

  private tick(): void {
    const now = performance.now();
    // Readings fall on a steady beat, however unevenly this timer runs.
    for (let due = this.started + this.count * STEP; due <= now; due = this.started + this.count * STEP) {
      const motion = this.motionAt(due);
      this.recent = [...this.recent, { ...motion, t: this.clock(due) }].slice(-READINGS_PER_MESSAGE);
      this.send({ kind: Kind.motion, sequence: this.count, readings: this.recent });
      this.count++;
    }
    this.queue = this.queue.filter((q) => q.from + (q.readings.at(-1)?.t ?? 0) + 100 > now);
  }

  private motionAt(at: number): Reading {
    for (const { from, readings } of this.queue) {
      const into = at - from, length = readings.at(-1)?.t ?? 0;
      if (into < 0 || into > length) continue;
      // Blend neighbours, so the hit lands at the exact moment asked for.
      let after = Math.min(readings.length - 1, Math.max(1, Math.round(into / (length / (readings.length - 1)))));
      while (after > 1 && readings[after - 1].t > into) after--;
      while (after < readings.length - 1 && readings[after].t < into) after++;
      const a = readings[after - 1], b = readings[after], share = (into - a.t) / (b.t - a.t);
      const mix = (key: keyof Reading) => a[key] + (b[key] - a[key]) * share;
      return { t: 0, gx: mix('gx'), gy: mix('gy'), gz: mix('gz'), ax: mix('ax'), ay: mix('ay'), az: mix('az') };
    }
    return this.rest[this.count % this.rest.length];
  }

  private hello(): void {
    this.send({
      kind: Kind.hello,
      info: {
        model: `Pretend phone ${this.options.player}`, android: '-', battery: 100, gyroscope: 'made up', accelerometer: 'made up',
        gyroscopeRange: (this.options.range * Math.PI) / 180, accelerometerRange: 78, claim: this.options.claim, pretend: true,
      },
    });
  }

  private receive(bytes: Uint8Array): void {
    const message = decode(bytes);
    if (!message || message.run !== this.run) return;
    if (message.kind === Kind.clockQuestion) this.send({ kind: Kind.clockAnswer, id: message.id, time: this.clock(performance.now()) });
    else if (message.kind === Kind.welcome) this.accepted = message.accepted;
    else if (message.kind === Kind.buzz && !this.buzzes.some((b) => b.id === message.id)) {
      this.buzzes.push({ id: message.id, milliseconds: message.milliseconds, strength: message.strength, at: performance.now() });
    }
  }

  private send(body: { kind: Kind } & Record<string, unknown>): void {
    const { key, player, device, port, host } = this.options;
    const bytes = encode({ key, player, device, run: this.run, ...body } as unknown as Message);
    this.later(() => this.socket.send(bytes, port, host, () => {}));
  }

  /** Applies this phone's delay and loss. */
  private later(action: () => void): void {
    const { delay, jitter, loss } = this.options;
    if (loss && this.random() < loss) return;
    const wait = delay + jitter * this.random();
    if (wait <= 0) return action();
    const timer = setTimeout(() => { this.timers.delete(timer); action(); }, wait);
    this.timers.add(timer);
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      player: { type: 'string', default: '1' }, port: { type: 'string', default: '8001' }, host: { type: 'string', default: '127.0.0.1' }, key: { type: 'string' },
      delay: { type: 'string', default: '0' }, jitter: { type: 'string', default: '0' }, loss: { type: 'string', default: '0' },
      ahead: { type: 'string', default: '5000000' }, drift: { type: 'string', default: '0' }, range: { type: 'string', default: '2000' },
      every: { type: 'string', default: '2500' }, speed: { type: 'string', default: '900' }, side: { type: 'string', default: 'forehand' }, replay: { type: 'string' },
    },
  });
  const saved = new URL('../.pairing.json', import.meta.url);
  const key = values.key ?? (JSON.parse(await readFile(saved, 'utf8')) as { key: string }).key;
  const player = Number(values.player) as Player;
  const phone = new PretendPhone({
    port: Number(values.port), host: values.host, key, player, delay: Number(values.delay), jitter: Number(values.jitter), loss: Number(values.loss),
    clockAhead: Number(values.ahead), clockDrift: Number(values.drift), range: Number(values.range), claim: true,
  }).start();
  const recorded = values.replay
    ? (await readFile(values.replay, 'utf8')).trim().split('\n').map((line) => (JSON.parse(line) as { motion: number[][] }).motion.map(([t, gx, gy, gz, ax, ay, az]) => ({ t, gx, gy, gz, ax, ay, az })))
    : null;
  let turn = 0;
  setInterval(() => {
    if (recorded) phone.play(recorded[turn++ % recorded.length]);
    else phone.swingAt(performance.now() + 1000, { speed: Number(values.speed), side: values.side as Side });
  }, Number(values.every));
  console.log(`Pretend phone for player ${player}, swinging every ${values.every} ms. Press Ctrl+C to stop.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
