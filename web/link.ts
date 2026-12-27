import { ClockMatcher } from '../shared/clock.ts';
import type { PhoneView, SwingResult, ToPage, ToServer } from '../shared/link.ts';
import type { Player } from '../shared/messages.ts';

type Kinds = { [M in ToPage as M['type']]: M };
type Listener<K extends keyof Kinds> = (message: Kinds[K]) => void;

/** What the page hears from the phones, and tells them. Every time it hands out is on the page's own clock. */
export abstract class Link {
  phones: PhoneView[] = [];
  connected = false;
  private readonly listeners: { [K in keyof Kinds]?: Set<Listener<K>> } = {};

  on<K extends keyof Kinds>(type: K, listener: Listener<K>): () => void {
    const set = (this.listeners[type] ??= new Set() as never) as Set<Listener<K>>;
    set.add(listener);
    return () => set.delete(listener);
  }
  protected tell(message: ToPage): void { for (const listener of this.listeners[message.type] ?? []) (listener as (m: ToPage) => void)(message); }

  phone(player: Player): PhoneView | undefined { return this.phones.find((p) => p.player === player); }

  abstract send(message: ToServer): void;
  /** Keeps a swing or a miss for later study. `at` is on the page's clock. */
  abstract record(result: SwingResult): void;
}

/** The connection to the Node program on this Mac. */
export class MacLink extends Link {
  private socket: WebSocket | null = null;
  private clock = new ClockMatcher();
  private asked = new Map<number, number>();
  private nextId = 1;
  /** Sent again after a reconnect, since a restarted game forgets them. */
  private readonly settings = new Map<Player, ToServer>();

  constructor() {
    super();
    this.open();
    setInterval(() => this.askClock(), 100);
  }

  send(message: ToServer): void {
    if (message.type === 'settings') this.settings.set(message.player, message);
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  /** Sends a swing or a miss to be recorded. `at` is on the page's clock; the Node program needs its own. */
  record(result: SwingResult): void { this.send({ type: 'result', result: { ...result, at: this.clock.toTheirs(result.at) } }); }

  private open(): void {
    const socket = new WebSocket(`ws://${location.host}/link?page=${import.meta.url.split('/').pop()}`);
    this.socket = socket;
    socket.onopen = () => {
      this.connected = true;
      this.clock = new ClockMatcher();
      this.asked.clear();
      for (const message of this.settings.values()) this.send(message);
    };
    socket.onmessage = (event) => this.receive(JSON.parse(event.data as string) as ToPage);
    socket.onclose = () => {
      this.connected = false;
      this.receive({ type: 'phones', phones: [] });
      setTimeout(() => this.open(), 500);
    };
  }

  private askClock(): void {
    const id = this.nextId++;
    this.asked.delete(id - 50);
    this.asked.set(id, performance.now());
    this.send({ type: 'clock', id });
  }

  private receive(message: ToPage): void {
    if (message.type === 'clock') {
      const asked = this.asked.get(message.id);
      if (asked !== undefined) this.clock.add(asked, message.time, performance.now());
      return;
    }
    if (message.type === 'refresh') {
      // Not again and again, in case refreshing doesn't help.
      const last = Number(sessionStorage.getItem('refreshed') ?? 0);
      if (Date.now() - last > 10_000) { sessionStorage.setItem('refreshed', String(Date.now())); location.reload(); }
      return;
    }
    if (message.type === 'phones') this.phones = message.phones;
    if ('at' in message) {
      if (!this.clock.ready) return;
      message.at = this.clock.toOurs(message.at);
      if ('heardAt' in message) message.heardAt = this.clock.toOurs(message.heardAt);
    }
    this.tell(message);
  }
}
