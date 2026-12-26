import type { Hit } from '../shared/link.ts';
import type { Player } from '../shared/messages.ts';
import { WallRally, type Coming, type Fault } from '../shared/wall.ts';
import { el, find, NAMES } from './dom.ts';
import type { Link } from './link.ts';
import { settings } from './settings.ts';
import type { Sound } from './sound.ts';
import { WallView } from './wallView.ts';

/** Time to read what went wrong before the next ball, in milliseconds. */
const BREATHER = 2300;
/** A swing this close to a missed ball was probably meant for it. */
const MEANT_FOR = 900;

/** The practice wall page: one player, one phone, the whole screen. */
export class Wall {
  running = false;
  private visible = false;
  private player: Player = 1;
  private rally = new WallRally();
  private restartAt = Infinity;
  private lastFrame = 0;
  private lastComing: Coming | null = null;
  /** The way the detector is watching for. */
  private side: Coming['side'] = 'forehand';
  private lastSwing = { at: -Infinity, power: 0, error: 0 };
  private readonly view = new WallView(find<HTMLCanvasElement>('#wall-court'));
  private readonly count = el('div', { class: 'count' });
  private readonly best = el('div', { class: 'best' });
  private readonly verdict = el('div', { class: 'verdict' });
  private readonly detail = el('div', { class: 'detail' });
  private readonly cue = el('div', { class: 'cue', hidden: true });
  private readonly startButton = el('button', { type: 'button', class: 'main', onclick: () => this.toggle() }, 'Start');
  private readonly phones = el('select', { 'aria-label': 'Phone', onchange: () => this.choose(Number(this.phones.value) as Player) });
  private readonly left = el('input', { type: 'checkbox', onchange: () => { settings.setLeftHanded(this.player, this.left.checked); this.choose(this.player); } });
  private readonly link: Link;
  private readonly sound: Sound;

  constructor(link: Link, sound: Sound) {
    this.link = link;
    this.sound = sound;
    find('#wall').append(
      el('div', { class: 'hud' }, this.count, this.best, this.verdict, this.detail), this.cue,
      el('div', { class: 'controls' }, el('label', {}, 'Phone', this.phones), el('label', {}, this.left, 'Left-handed'), this.startButton,
        el('button', { type: 'button', onclick: () => void find('#wall').requestFullscreen() }, 'Full screen')));
    link.on('start', ({ player }) => { if (this.visible && player === this.player) this.view.startSwing(performance.now()); });
    link.on('cancel', ({ player }) => { if (player === this.player) this.view.cancelSwing(); });
    link.on('hit', (hit) => { if (this.visible && hit.player === this.player) this.swing(hit); });
    link.on('phones', () => this.checkPhones());
    addEventListener('keydown', (event) => {
      if (this.visible && event.key === ' ' && !event.repeat && !(event.target instanceof HTMLButtonElement)) { event.preventDefault(); this.toggle(); }
    });
  }

  show(visible: boolean): void {
    if (this.visible && !visible) this.stop();
    if (visible === this.visible) return;
    this.visible = visible;
    if (!visible) return;
    if (!this.link.phone(this.player)?.connected) this.player = this.link.phones.find((p) => p.connected)?.player ?? this.player;
    this.choose(this.player);
    this.checkPhones();
    this.say('', 'Hit the ball as the ring closes on it. Press Start.');
    requestAnimationFrame(this.frame);
  }

  /** The ball on its way, on the page's clock. The browser test reads this. */
  get coming(): Coming | null { return this.running ? this.rally.coming : null; }

  toggle(): void {
    this.sound.wake();
    if (this.running) return this.stop('Stopped. Press Start to play again.');
    if (!this.link.phone(this.player)?.connected) return this.say('No phone', 'Open the racket app on a phone, or pair it on the Pair page.');
    this.running = true;
    this.startButton.textContent = 'Stop';
    this.link.send({ type: 'playing', player: this.player, on: true, where: 'wall' });
    this.newRally(performance.now());
  }

  private stop(why = ''): void {
    if (!this.running) return;
    this.running = false;
    this.restartAt = Infinity;
    this.startButton.textContent = 'Start';
    this.cue.hidden = true;
    this.rally = new WallRally();
    this.rally.leftHanded = this.left.checked;
    this.link.send({ type: 'playing', player: this.player, on: false, where: 'wall' });
    this.say('', why);
  }

  private newRally(now: number): void {
    this.restartAt = Infinity;
    this.rally.judge.screenDelay = settings.screenDelay();
    this.rally.start(now);
    this.say('', '');
    this.showCount();
  }

  private choose(player: Player): void {
    if (this.running && player !== this.player) this.stop('Phone changed. Press Start to play.');
    this.player = player;
    this.left.checked = settings.leftHanded(player);
    this.rally.leftHanded = this.left.checked;
    this.view.choose(player);
    this.askFor('forehand');
  }

  /** Tells the detector which way the next swing will turn. */
  private askFor(side: Coming['side']): void {
    this.side = side;
    this.link.send({ type: 'settings', player: this.player, side, leftHanded: this.left.checked });
  }

  private checkPhones(): void {
    if (!this.visible) return;
    const connected = this.link.phones.filter((p) => p.connected), wanted = connected.map((p) => `${p.player}${p.info.model}`).join();
    if (this.phones.dataset.shown !== wanted) {
      this.phones.dataset.shown = wanted;
      this.phones.replaceChildren(...(connected.length ? connected.map((p) => el('option', { value: String(p.player) }, `${NAMES[p.player]}: ${p.info.model}`)) : [el('option', { value: String(this.player) }, 'None connected')]));
      if (connected.length && !connected.some((p) => p.player === this.player) && !this.running) this.choose(connected[0].player);
      this.phones.value = String(this.player);
    }
    if (this.running && !connected.some((p) => p.player === this.player)) this.stop('The phone disconnected. Open the racket app, then press Start.');
  }

  private swing({ player, swing, at, power, speed }: Hit): void {
    const { side } = this, { leftHanded } = this.rally, judged = this.running ? this.rally.swing(at, power) : null;
    this.lastSwing = { at, power, error: judged?.error ?? 0 };
    if (judged) {
      const { verdict, error } = judged;
      this.link.send({ type: 'buzz', player, milliseconds: verdict === 'perfect' ? 45 : 30, strength: Math.round(120 + 135 * power) });
      this.sound.hit(power, verdict === 'perfect', 0);
      this.cue.hidden = true;
      this.say(verdict === 'perfect' ? 'Perfect' : verdict === 'early' ? 'Early' : 'Late', `${Math.round(Math.abs(error))} ms ${error < 0 ? 'early' : 'late'} · power ${Math.round(power * 100)}%`);
    } else {
      this.sound.whoosh(0);
      if (!this.running) this.say('Swing', `${Math.round(speed)}°/s · power ${Math.round(power * 100)}%`);
    }
    this.link.record({ player, swing, at, verdict: judged?.verdict ?? 'no ball', error: judged?.error ?? null, power, speed, side, leftHanded, during: this.running ? 'wall' : 'wall, stopped' });
  }

  private readonly frame = (): void => {
    if (!this.visible) return;
    const now = performance.now();
    // After a pause, such as a covered window, start again rather than losing a ball nobody saw.
    if (this.running && now - this.lastFrame > 1000 && this.lastFrame) this.newRally(now);
    this.lastFrame = now;
    if (now >= this.restartAt) this.newRally(now);
    if (this.running) for (const event of this.rally.update(now)) {
      switch (event.type) {
        case 'coming':
          this.lastComing = this.rally.coming;
          this.askFor(event.side);
          this.cue.textContent = event.side === 'forehand' ? 'Forehand' : 'Backhand';
          this.cue.className = `cue ${(event.side === 'forehand') !== this.rally.leftHanded ? 'right' : 'left'}`;
          this.cue.hidden = false;
          this.showCount();
          break;
        case 'bounce':
          this.sound.bounce(0);
          if (event.spot.z < 0 && !this.rally.over) this.view.markSpot(event.spot, now, Math.abs(event.spot.x) < 4.2 && event.spot.z > -12);
          break;
        case 'wall': this.sound.wall(); break;
        case 'net': this.sound.bounce(0); break;
        case 'over': this.lost(event.fault, event.hits, now); break;
      }
    }
    this.view.draw(now, this.rally, this.running ? this.rally.ball(now) : null, this.running ? this.rally.coming : null);
    requestAnimationFrame(this.frame);
  };

  private lost(fault: Fault, hits: number, now: number): void {
    const { at, power, error } = this.lastSwing, missed = this.lastComing;
    this.cue.hidden = true;
    if (fault === 'miss' && missed) {
      const off = Math.round(at - missed.arrival);
      this.say('Missed', Math.abs(off) < MEANT_FOR ? `You swung ${Math.abs(off)} ms too ${off < 0 ? 'early' : 'late'}` : 'No swing seen');
      this.link.record({ player: this.player, swing: 0, at: missed.arrival, verdict: 'miss', error: null, power: 0, speed: 0, side: missed.side, leftHanded: this.rally.leftHanded, during: 'wall' });
    } else if (fault === 'net') this.say('Into the net', 'Badly timed and too soft');
    else this.say('Out', power > 0.8 && Math.abs(error) < 107 ? 'Too hard for that timing, so it went long' : `Too ${error < 0 ? 'early' : 'late'}, so it went wide`);
    if (hits > settings.bestRally()) settings.setBestRally(hits);
    this.showCount();
    this.restartAt = now + BREATHER;
  }

  private showCount(): void {
    this.count.textContent = String(this.rally.hits);
    this.best.textContent = `Best ${Math.max(settings.bestRally(), this.rally.hits)}`;
  }
  private say(verdict: string, detail: string): void { this.verdict.textContent = verdict; this.detail.textContent = detail; }
}
