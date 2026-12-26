import { describe, expect, it } from 'vitest';
import { decode, encode, Kind, pairingLink, ReadingOrder, type Message, type Reading } from '../shared/messages.ts';

const header = { key: '00ff10a1b2c3d4e5', player: 2 as const, device: 0xfedcba98, run: 65000 };
const reading = (t: number): Reading => ({ t, gx: 1.5, gy: -2.25, gz: 34.5, ax: 0, ay: 9.75, az: -78 });
const info = { model: 'Pixel', android: '11', battery: 50, gyroscope: 'g', accelerometer: 'a', gyroscopeRange: 34.9, accelerometerRange: 78 };

describe('messages', () => {
  it.each<Message>([
    { ...header, kind: Kind.motion, sequence: 4e9, readings: [reading(1234.567891), reading(8_000_000_000.25)] },
    { ...header, kind: Kind.clockAnswer, id: 7, time: 123456789.123456 },
    { ...header, kind: Kind.hello, info },
    { ...header, kind: Kind.clockQuestion, id: 8 },
    { ...header, kind: Kind.buzz, id: 9, milliseconds: 300, strength: 255 },
    { ...header, kind: Kind.welcome, accepted: true },
  ])('kind $kind arrives as it was sent', (message) => { expect(decode(encode(message))).toEqual(message); });

  it('matches the exact bytes the Android app sends', () => {
    const bytes = encode({ ...header, kind: Kind.clockAnswer, id: 1, time: 0.000258 });
    expect(Buffer.from(bytes).toString('hex')).toBe('5254' + '01' + '02' + '00ff10a1b2c3d4e5' + '02' + 'fedcba98' + 'fde8' + '00000001' + '0000000000000102');
  });

  it('ignores damaged messages', () => {
    const good = encode({ ...header, kind: Kind.motion, sequence: 1, readings: [reading(1)] });
    for (let length = 0; length < good.length; length++) expect(decode(good.subarray(0, length))).toBeNull();
    const bad = encode({ ...header, kind: Kind.motion, sequence: 1, readings: [{ ...reading(1), gx: NaN }] });
    expect(decode(bad)).toBeNull();
    expect(decode(new TextEncoder().encode('RT hello there, this is not a message'))).toBeNull();
  });

  it('writes pairing links the app can read', () => {
    expect(pairingLink('192.168.1.7', 8001, header.key, 1)).toBe('racket://192.168.1.7:8001/?k=00ff10a1b2c3d4e5&p=1');
  });
});

describe('reading order', () => {
  const batch = (last: number) => Array.from({ length: Math.min(8, last + 1) }, (_, i) => reading(last - Math.min(7, last) + i));
  const times = (list: Reading[]) => list.map((r) => r.t);

  it('fills in lost messages from the next, and drops repeats and late ones', () => {
    const order = new ReadingOrder();
    expect(times(order.accept(0, batch(0)))).toEqual([0]);
    expect(times(order.accept(5, batch(5)))).toEqual([1, 2, 3, 4, 5]);
    expect(order.accept(3, batch(3))).toEqual([]);
    expect(order.accept(5, batch(5))).toEqual([]);
    expect(order.missing).toBe(0);
  });

  it('counts readings that no message brought', () => {
    const order = new ReadingOrder();
    order.accept(0, batch(0));
    expect(times(order.accept(10, batch(10)))).toEqual([3, 4, 5, 6, 7, 8, 9, 10]);
    expect(order.missing).toBe(2);
  });
});
