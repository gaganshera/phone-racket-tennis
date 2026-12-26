import { createSocket, type RemoteInfo, type Socket } from 'node:dgram';
import { EventEmitter } from 'node:events';
import { ShapeReader, type Shape } from '../shared/aim.ts';
import { ClockMatcher } from '../shared/clock.ts';
import { decode, encode, Kind, ReadingOrder, type Message, type PhoneInfo, type Player, type Reading } from '../shared/messages.ts';
import { KnockDetector, SwingDetector, type Side } from '../shared/swing.ts';

/** A correction for one phone, found by the fair phones check. It belongs to the phone, never to the player. */
export interface Correction { milliseconds: number; speed: number }

const DEGREES = 180 / Math.PI;
const CONNECTED_FOR = 1000;
/** Another phone may take the place of one that has been silent this long. */
const PLACE_KEPT = 3000;
/** Raw readings kept for recordings: 5 seconds at 200 a second. */
const KEPT_READINGS = 1000;
/** A gap this long counts as a break in the connection, not as a slow message. */
const LONG_GAP = 100;

interface Phone {
  player: Player; device: number; run: number; address: string; port: number;
  info: PhoneInfo; heard: number;
  order: ReadingOrder; clock: ClockMatcher; swings: SwingDetector; otherWay: SwingDetector; shapes: ShapeReader; knocks: KnockDetector;
  readings: Reading[]; count: number; lastArrival: number;
  swing: number;
  longestGap: number; longGaps: number;
  /** When each long gap ended, and how long it was. */
  gaps: { at: number; length: number }[];
}

export interface PhoneStatus {
  player: Player; device: number; info: PhoneInfo; connected: boolean;
  readingsPerSecond: number; roundTrip: number | null; drift: number; clockReady: boolean;
  missing: number; longestGap: number; longGaps: number; correction: Correction;
}

/** `at` and `heardAt` are on this program's clock: when it happened, and when we learned of it. */
export interface PhoneEvents {
  start: [{ player: Player; swing: number; at: number }];
  cancel: [{ player: Player; swing: number }];
  hit: [{ player: Player; device: number; swing: number; at: number; heardAt: number; speed: number; confirming: number; beyondLimit: boolean; shape: Shape | null }];
  knock: [{ player: Player; at: number; heardAt: number }];
  /** A full swing the opposite way to the one asked for, such as a backhand at a forehand. */
  'other way': [{ player: Player; at: number }];
}

/** Receives both phones' motion and turns it into swings, on this program's clock. */
export class PhoneHub extends EventEmitter<PhoneEvents> {
  private readonly key: string;
  private readonly corrections: Map<number, Correction>;
  private readonly socket: Socket = createSocket({ type: 'udp4', recvBufferSize: 1 << 20 });
  private readonly phones = new Map<Player, Phone>();
  private readonly settings: Record<Player, { side: Side; leftHanded: boolean }> = {
    1: { side: 'forehand', leftHanded: false }, 2: { side: 'forehand', leftHanded: false },
  };
  private readonly questions = new Map<number, number>();
  private nextId = Math.floor(Math.random() * 1e9);
  private nextSwing = 1;
  private timer?: NodeJS.Timeout;
  private countedAt = performance.now();
  private rates: Record<Player, number> = { 1: 0, 2: 0 };

  constructor(key: string, corrections: Map<number, Correction> = new Map()) {
    super();
    this.key = key;
    this.corrections = corrections;
  }

  async listen(port: number): Promise<number> {
    this.socket.on('message', (bytes, from) => this.receive(bytes, from));
    await new Promise<void>((done, fail) => {
      this.socket.once('error', fail);
      this.socket.bind(port, () => { this.socket.off('error', fail); done(); });
    });
    this.socket.on('error', (error) => console.error('UDP:', error.message));
    this.timer = setInterval(() => this.askClocks(), 100);
    return this.socket.address().port;
  }

  async close(): Promise<void> {
    clearInterval(this.timer);
    await new Promise<void>((done) => this.socket.close(() => done()));
  }

  set(player: Player, side: Side, leftHanded: boolean): void {
    this.settings[player] = { side, leftHanded };
    const phone = this.phones.get(player);
    if (phone) this.watchFor(phone);
  }

  settingsOf(player: Player): { side: Side; leftHanded: boolean } { return this.settings[player]; }

  correct(device: number, correction: Correction): void { this.corrections.set(device, correction); }

  /** Sent three times in case one is lost. The phone buzzes once. */
  buzz(player: Player, milliseconds: number, strength: number): void {
    const phone = this.phones.get(player);
    if (!phone) return;
    const id = this.id();
    const send = () => this.send(phone, { kind: Kind.buzz, id, milliseconds, strength });
    send();
    setTimeout(send, 5);
    setTimeout(send, 15);
  }

  /** Raw readings between two moments on this program's clock, times included. */
  motion(player: Player, from: number, to: number): Reading[] {
    const phone = this.phones.get(player);
    if (!phone?.clock.ready) return [];
    return phone.readings.filter((r) => { const at = phone.clock.toOurs(r.t); return at >= from && at <= to; });
  }

  resetGaps(): void { for (const phone of this.phones.values()) { phone.longestGap = 0; phone.longGaps = 0; phone.gaps = []; } }
  gaps(player: Player): readonly { at: number; length: number }[] { return this.phones.get(player)?.gaps ?? []; }

  /** Both phones' largest rotation in degrees per second; power uses the smaller. */
  get ranges(): number[] { return [...this.phones.values()].map((p) => p.info.gyroscopeRange * DEGREES * this.correctionOf(p).speed); }

  status(): PhoneStatus[] {
    const now = performance.now(), seconds = (now - this.countedAt) / 1000;
    if (seconds >= 0.9) {
      for (const phone of this.phones.values()) { this.rates[phone.player] = phone.count / seconds; phone.count = 0; }
      this.countedAt = now;
    }
    return [...this.phones.values()].map((phone) => ({
      player: phone.player, device: phone.device, info: phone.info, connected: now - phone.heard < CONNECTED_FOR,
      readingsPerSecond: Math.round(this.rates[phone.player]),
      roundTrip: phone.clock.ready ? phone.clock.quickestRoundTrip : null, drift: phone.clock.driftPerMillion, clockReady: phone.clock.ready,
      missing: phone.order.missing,
      longestGap: Math.max(phone.longestGap, phone.lastArrival ? now - phone.lastArrival : 0), longGaps: phone.longGaps,
      correction: this.correctionOf(phone),
    }));
  }

  latest(player: Player): Reading | undefined { return this.phones.get(player)?.readings.at(-1); }

  private watchFor(phone: Phone): void {
    const { side, leftHanded } = this.settings[phone.player];
    Object.assign(phone.swings, { side, leftHanded });
    Object.assign(phone.otherWay, { side: side === 'forehand' ? 'backhand' : 'forehand', leftHanded });
  }
  private correctionOf(phone: Phone): Correction { return this.corrections.get(phone.device) ?? { milliseconds: 0, speed: 1 }; }
  private id(): number { return (this.nextId = (this.nextId + 1) % 0x7fffffff); }

  private send(phone: Phone, message: DistributiveOmit<Message, 'key' | 'player' | 'device' | 'run'>): void {
    const { player, device, run } = phone;
    this.socket.send(encode({ key: this.key, player, device, run, ...message } as Message), phone.port, phone.address, () => {});
  }

  private askClocks(): void {
    const now = performance.now();
    for (const [id, asked] of this.questions) if (now - asked > 2000) this.questions.delete(id);
    for (const phone of this.phones.values()) {
      if (now - phone.heard > 5000) continue;
      const id = this.id();
      this.questions.set(id, performance.now());
      this.send(phone, { kind: Kind.clockQuestion, id });
    }
  }

  private receive(bytes: Uint8Array, from: RemoteInfo): void {
    const now = performance.now();
    const message = decode(bytes);
    if (!message || message.key !== this.key) return;
    if (message.kind === Kind.hello) return this.welcome(message, message.info, from, now);
    const phone = this.phones.get(message.player);
    if (!phone || phone.device !== message.device || phone.run !== message.run) return;
    phone.heard = now;
    if (message.kind === Kind.clockAnswer) {
      const asked = this.questions.get(message.id);
      this.questions.delete(message.id);
      if (asked !== undefined) phone.clock.add(asked, message.time, now);
    } else if (message.kind === Kind.motion) this.move(phone, message.sequence, message.readings, now);
  }

  private welcome(message: Message, info: PhoneInfo, from: RemoteInfo, now: number): void {
    const { player, device, run } = message;
    let phone = this.phones.get(player);
    if (phone && phone.device !== device && !info.claim && now - phone.heard < PLACE_KEPT) {
      const taken = encode({ key: this.key, player, device, run, kind: Kind.welcome, accepted: false });
      this.socket.send(taken, from.port, from.address, () => {});
      return;
    }
    if (!phone || phone.device !== device || phone.run !== run) {
      // A phone that scanned the other player's code gives up its old place.
      for (const [other, p] of this.phones) if (p.device === device) this.phones.delete(other);
      phone = {
        player, device, run, address: from.address, port: from.port, info, heard: now,
        order: new ReadingOrder(), clock: new ClockMatcher(), swings: new SwingDetector(), otherWay: new SwingDetector(), shapes: new ShapeReader(), knocks: new KnockDetector(),
        readings: [], count: 0, lastArrival: 0, swing: 0, longestGap: 0, longGaps: 0, gaps: [],
      };
      phone.swings.range = info.gyroscopeRange * DEGREES;
      phone.otherWay.range = phone.swings.range;
      this.watchFor(phone);
      this.phones.set(player, phone);
    }
    Object.assign(phone, { info, heard: now, address: from.address, port: from.port });
    this.send(phone, { kind: Kind.welcome, accepted: true });
  }

  private move(phone: Phone, sequence: number, repeated: Reading[], now: number): void {
    const fresh = phone.order.accept(sequence, repeated);
    if (!fresh.length) return;
    if (phone.lastArrival) {
      const gap = now - phone.lastArrival;
      phone.longestGap = Math.max(phone.longestGap, gap);
      if (gap > LONG_GAP) { phone.longGaps++; phone.gaps.push({ at: now, length: gap }); }
    }
    phone.lastArrival = now;
    phone.count += fresh.length;
    phone.readings.push(...fresh);
    if (phone.readings.length > KEPT_READINGS * 1.2) phone.readings.splice(0, phone.readings.length - KEPT_READINGS);
    const { player, clock } = phone;
    const correction = this.correctionOf(phone);
    const ours = (t: number) => clock.toOurs(t) + correction.milliseconds;
    for (const reading of fresh) {
      const event = phone.swings.push(reading), knock = phone.knocks.push(reading), opposite = phone.otherWay.push(reading);
      phone.shapes.push(reading, phone.swings.upwards);
      if (!clock.ready) continue;
      if (opposite?.type === 'hit') this.emit('other way', { player, at: ours(opposite.t) });
      if (knock !== null) this.emit('knock', { player, at: ours(knock), heardAt: now });
      if (event?.type === 'start') {
        phone.swing = this.nextSwing++;
        this.emit('start', { player, swing: phone.swing, at: ours(event.t) });
      } else if (event?.type === 'cancel') this.emit('cancel', { player, swing: phone.swing });
      else if (event?.type === 'hit') {
        this.emit('hit', {
          player, device: phone.device, swing: phone.swing, at: ours(event.t), heardAt: now, speed: event.speed * correction.speed,
          confirming: event.confirmedAt - event.t, beyondLimit: event.beyondLimit, shape: phone.shapes.at(event.t, phone.swings.side, phone.swings.leftHanded),
        });
      }
    }
  }
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
