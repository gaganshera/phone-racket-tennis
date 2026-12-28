import type { PhoneView, ToServer } from '../../shared/link.ts';
import { Hub, type Correction } from '../../shared/hub.ts';
import type { Player } from '../../shared/messages.ts';
import { powerOf } from '../../shared/swing.ts';
import { Link } from '../link.ts';
import { answer, callsTo, secret } from './connect.ts';

const PLAYERS: Player[] = [1, 2];
/** With no phone and nobody on the page, stop asking whether one is calling after this long. */
const GIVE_UP = 10 * 60_000;

class PageHub extends Hub<RTCDataChannel> {
  constructor(key: string, corrections: Map<number, Correction>) { super(key, corrections); this.startClock(); }
  protected post(bytes: Uint8Array, to: RTCDataChannel): void { if (to.readyState === 'open') to.send(bytes as Uint8Array<ArrayBuffer>); }
}

/** Kept while this tab is open, so a refresh finds the same phones again and a second tab is its own game. */
function kept(name: string, make: () => string): string {
  const value = sessionStorage.getItem(name) ?? make();
  sessionStorage.setItem(name, value);
  return value;
}

/** Playing online: the phones talk straight to this page, which does what the Mac's program does in the local game. */
export class OnlineLink extends Link {
  readonly room = kept('room', () => secret(16));
  private readonly key = kept('key', () => secret(16, '0123456789abcdef'));
  private readonly corrections = new Map<number, Correction>(JSON.parse(localStorage.getItem('corrections') ?? '[]') as [number, Correction][]);
  private readonly hub = new PageHub(this.key, this.corrections);
  private readonly peers = new Map<Player, RTCPeerConnection>();
  private readonly answering = new Set<string>();
  private active = performance.now();

  constructor() {
    super();
    this.connected = true;
    const { hub } = this;
    for (const type of ['start', 'cancel', 'knock', 'other way'] as const) hub.on(type, (event) => this.tell({ type, ...event } as never));
    hub.on('hit', (event) => this.tell({ type: 'hit', ...event, power: powerOf(event.speed, hub.ranges) }));
    setInterval(() => { this.phones = hub.status() as PhoneView[]; this.tell({ type: 'phones', phones: this.phones }); }, 250);
    setInterval(() => { for (const player of PLAYERS) { const reading = hub.latest(player); if (reading) this.tell({ type: 'live', player, reading }); } }, 33);
    for (const type of ['pointerdown', 'keydown', 'visibilitychange']) addEventListener(type, () => { this.active = performance.now(); }, true);
    void this.listen();
  }

  /** What a phone opens to become this player's racket. The part after # never leaves the two devices. */
  racket(player: Player): string {
    // Played from a computer at home, the game is at localhost, and phones have an address of their own.
    const phones = document.querySelector<HTMLMetaElement>('meta[name=phones]')?.content;
    return new URL(`racket.html#${this.room}.${this.key}.${player}`, phones ?? location.href).href;
  }

  send(message: ToServer): void {
    const { hub } = this;
    if (message.type === 'settings') hub.set(message.player, message.side, message.leftHanded);
    else if (message.type === 'buzz') hub.buzz(message.player, message.milliseconds, message.strength);
    else if (message.type === 'reset gaps') hub.resetGaps();
    else if (message.type === 'correct') {
      hub.correct(message.device, { milliseconds: message.milliseconds, speed: message.speed });
      localStorage.setItem('corrections', JSON.stringify([...this.corrections]));
    }
    // Nothing is recorded: people's swings stay on their own computer.
  }
  record(): void {}

  /** Asks whether a phone is calling, only as often as someone is likely to be. */
  private async listen(): Promise<void> {
    for (;;) {
      const choosing = location.hash === '#pair', connected = this.phones.filter((p) => p.connected).length, dropped = this.phones.length > connected;
      const idle = performance.now() - this.active > GIVE_UP && !dropped;
      if (!document.hidden && (choosing || dropped || connected === 0) && !idle) {
        try {
          const calls = await callsTo(this.room);
          for (const player of PLAYERS) { const call = calls[player]; if (call && !this.answering.has(call.id)) void this.take(player, call); }
        } catch { /* Offline for a moment. Ask again. */ }
      }
      await new Promise((done) => setTimeout(done, choosing || dropped ? 900 : 2200));
    }
  }
  private async take(player: Player, call: { id: string; sdp: string }): Promise<void> {
    this.answering.add(call.id);
    const line = await answer(this.room, player, call).catch(() => null);
    if (!line) return;
    this.peers.get(player)?.close();
    this.peers.set(player, line.peer);
    line.channel.onmessage = ({ data }) => this.hub.receive(new Uint8Array(data as ArrayBuffer), line.channel);
  }
}
