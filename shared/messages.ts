/**
 * What the phones and the Mac say to each other over UDP. The Android app has its own copy of this format in
 * `Messages.kt`: change both together, and raise VERSION. All numbers are big-endian.
 *
 * Every message starts with: "RT", version (1 byte), kind (1), key (8), player (1), device (4), run (2).
 * `device` stays the same for a phone; `run` is new each time its app starts sending.
 */
export const VERSION = 1;
export const HEADER_BYTES = 19;
export const READING_BYTES = 32;
export const READINGS_PER_MESSAGE = 8;

export const Kind = { motion: 1, clockAnswer: 2, hello: 3, clockQuestion: 4, buzz: 5, welcome: 6 } as const;
export type Kind = (typeof Kind)[keyof typeof Kind];
export type Player = 1 | 2;

/** One gyroscope reading with the latest acceleration. Axes are the phone's: x right, y up its long side, z out of the screen. */
export interface Reading {
  /** The phone's own sensor time, in milliseconds. */
  t: number;
  /** Rotation in radians per second. */
  gx: number; gy: number; gz: number;
  /** Acceleration in m/s², gravity included. */
  ax: number; ay: number; az: number;
}

/** What a phone reports about itself. */
export interface PhoneInfo {
  model: string;
  android: string;
  battery: number;
  gyroscope: string;
  accelerometer: string;
  /** Largest rotation the gyroscope can report, in radians per second. */
  gyroscopeRange: number;
  /** Largest acceleration it can report, in m/s². */
  accelerometerRange: number;
  /** True just after scanning the code: this phone takes the place of any other. */
  claim?: boolean;
  /** True for a pretend phone. Its checks never count as home checks. */
  pretend?: boolean;
}

export interface Header { key: string; player: Player; device: number; run: number }
export type Message = Header & (
  | { kind: typeof Kind.motion; sequence: number; readings: Reading[] }
  | { kind: typeof Kind.clockAnswer; id: number; time: number }
  | { kind: typeof Kind.hello; info: PhoneInfo }
  | { kind: typeof Kind.clockQuestion; id: number }
  | { kind: typeof Kind.buzz; id: number; milliseconds: number; strength: number }
  | { kind: typeof Kind.welcome; accepted: boolean }
);

const toNanoseconds = (ms: number) => BigInt(Math.round(ms * 1e6));
const toMilliseconds = (ns: bigint) => Number(ns) / 1e6;

export function encode(message: Message): Uint8Array {
  const text = message.kind === Kind.hello ? new TextEncoder().encode(JSON.stringify(message.info)) : null;
  const body = message.kind === Kind.motion ? 5 + message.readings.length * READING_BYTES
    : message.kind === Kind.clockAnswer ? 12
    : message.kind === Kind.clockQuestion ? 4
    : message.kind === Kind.buzz ? 7
    : message.kind === Kind.welcome ? 1
    : text!.length;
  const bytes = new Uint8Array(HEADER_BYTES + body);
  const view = new DataView(bytes.buffer);
  bytes.set([0x52, 0x54, VERSION, message.kind]);
  for (let i = 0; i < 8; i++) bytes[4 + i] = parseInt(message.key.slice(i * 2, i * 2 + 2), 16);
  view.setUint8(12, message.player);
  view.setUint32(13, message.device);
  view.setUint16(17, message.run);
  let at = HEADER_BYTES;
  switch (message.kind) {
    case Kind.motion:
      view.setUint32(at, message.sequence);
      view.setUint8(at + 4, message.readings.length);
      at += 5;
      for (const r of message.readings) {
        view.setBigInt64(at, toNanoseconds(r.t));
        [r.gx, r.gy, r.gz, r.ax, r.ay, r.az].forEach((value, i) => view.setFloat32(at + 8 + i * 4, value));
        at += READING_BYTES;
      }
      break;
    case Kind.clockAnswer:
      view.setUint32(at, message.id);
      view.setBigInt64(at + 4, toNanoseconds(message.time));
      break;
    case Kind.clockQuestion: view.setUint32(at, message.id); break;
    case Kind.buzz:
      view.setUint32(at, message.id);
      view.setUint16(at + 4, message.milliseconds);
      view.setUint8(at + 6, message.strength);
      break;
    case Kind.welcome: view.setUint8(at, message.accepted ? 1 : 0); break;
    case Kind.hello: bytes.set(text!, at); break;
  }
  return bytes;
}

/** Reads a message, or returns null for anything that isn't one of ours. */
export function decode(bytes: Uint8Array): Message | null {
  if (bytes.length < HEADER_BYTES || bytes[0] !== 0x52 || bytes[1] !== 0x54 || bytes[2] !== VERSION) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const player = bytes[12];
  if (player !== 1 && player !== 2) return null;
  const header: Header = {
    key: Array.from(bytes.subarray(4, 12), (b) => b.toString(16).padStart(2, '0')).join(''),
    player, device: view.getUint32(13), run: view.getUint16(17),
  };
  const body = bytes.length - HEADER_BYTES;
  let at = HEADER_BYTES;
  switch (bytes[3]) {
    case Kind.motion: {
      if (body < 5) return null;
      const sequence = view.getUint32(at), count = view.getUint8(at + 4);
      if (body !== 5 + count * READING_BYTES) return null;
      at += 5;
      const readings: Reading[] = [];
      for (let i = 0; i < count; i++, at += READING_BYTES) {
        const f = (n: number) => view.getFloat32(at + 8 + n * 4);
        const reading = { t: toMilliseconds(view.getBigInt64(at)), gx: f(0), gy: f(1), gz: f(2), ax: f(3), ay: f(4), az: f(5) };
        if (!Object.values(reading).every(Number.isFinite)) return null;
        readings.push(reading);
      }
      return { ...header, kind: Kind.motion, sequence, readings };
    }
    case Kind.clockAnswer:
      return body === 12 ? { ...header, kind: Kind.clockAnswer, id: view.getUint32(at), time: toMilliseconds(view.getBigInt64(at + 4)) } : null;
    case Kind.clockQuestion: return body === 4 ? { ...header, kind: Kind.clockQuestion, id: view.getUint32(at) } : null;
    case Kind.buzz:
      return body === 7
        ? { ...header, kind: Kind.buzz, id: view.getUint32(at), milliseconds: view.getUint16(at + 4), strength: view.getUint8(at + 6) }
        : null;
    case Kind.welcome: return body === 1 ? { ...header, kind: Kind.welcome, accepted: view.getUint8(at) === 1 } : null;
    case Kind.hello:
      try {
        const info = JSON.parse(new TextDecoder().decode(bytes.subarray(at))) as PhoneInfo;
        return typeof info === 'object' && info !== null && info.gyroscopeRange > 0 ? { ...header, kind: Kind.hello, info } : null;
      } catch { return null; }
    default: return null;
  }
}

/** The text in a pairing QR code. */
export const pairingLink = (address: string, port: number, key: string, player: Player) =>
  `racket://${address}:${port}/?k=${key}&p=${player}`;

/**
 * Keeps readings in order and drops repeats. Each message repeats the last few readings, so one that is lost costs
 * nothing if the next arrives. Reading numbers count up from the phone's first reading.
 */
export class ReadingOrder {
  private last = -1;
  /** Readings that never arrived in any message. */
  missing = 0;

  accept(sequence: number, readings: readonly Reading[]): Reading[] {
    const first = sequence - readings.length + 1;
    if (this.last >= 0 && first > this.last + 1) this.missing += first - this.last - 1;
    const fresh = readings.slice(Math.max(0, this.last + 1 - first));
    this.last = Math.max(this.last, sequence);
    return fresh;
  }
}
