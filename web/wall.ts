import type { Hit } from '../shared/link.ts';
import type { Player } from '../shared/messages.ts';
import { turn } from '../shared/strokes.ts';
import { WallRally, type Coming, type Fault } from '../shared/wall.ts';
import { AIM_LEARNED, aimNote, aimOfHit, AIMS } from './aiming.ts';
import { el, find, NAMES } from './dom.ts';
import { Choice, Half, pop } from './hud.ts';
import type { Link } from './link.ts';
import { getArena } from './look/arena.ts';
import { whyMissed } from './missed.ts';
import { settings } from './settings.ts';
import { RACKET } from './store.ts';
import type { Sound } from './sound.ts';
import { drawWall } from './views.ts';

/** Time to read what went wrong before the next ball, in milliseconds. */
const BREATHER = 2300;

/** The practice wall page: one player, one phone, the whole screen. */
export class Wall {
  running = false;
  private visible = false;
  private player: Player = 1;
  private rally = new WallRally();
  private restartAt = Infinity;
  private shownPhones = '';
  private markedOut = false;
  private lastFrame = 0;
  private lastComing: Coming | null = null;
  /** The way the detector is watching for. */
  private side: Coming['side'] = 'forehand';
  private otherWayAt = -Infinity;
  private lastSwing = { at: -Infinity, power: 0, error: 0 };
  private readonly count = el('div', { class: 'count' });
  private readonly best = el('div', { class: 'best' });
  private readonly half = new Half(el('div', { class: 'half' }));
  private readonly rallyBox = el('div', { class: 'rally' }, this.count, this.best);
  private readonly note = el('p', { class: 'lead' });
  private readonly phones = new Choice<string>('Phone', {}, '1', (value) => this.choose(Number(value) as Player));
  private readonly hand = new Choice<'right' | 'left'>('Hand', { right: 'Right-handed', left: 'Left-handed' }, 'right', (value) => { settings.setLeftHanded(this.player, value === 'left'); this.choose(this.player); });
  private readonly aim = new Choice<'timing' | 'swing'>('Aim', AIMS, settings.aimBySwing() ? 'swing' : 'timing', (value) => { settings.setAimBySwing(value === 'swing'); this.tellAim(); });
  private readonly setup = el('div', { class: 'setup' }, el('h2', {}, 'Practice wall'), this.note, this.phones.root, this.aim.root, this.hand.root,
    el('div', { class: 'go' }, el('button', { type: 'button', class: 'main', onclick: () => this.toggle() }, 'Start')));
  private readonly corner = el('div', { class: 'corner', hidden: true }, el('button', { type: 'button', onclick: () => this.toggle() }, 'Stop'), el('button', { type: 'button', onclick: () => void document.documentElement.requestFullscreen() }, 'Full screen'));
  private readonly link: Link;
  private readonly sound: Sound;

  constructor(link: Link, sound: Sound) {
    this.link = link;
    this.sound = sound;
    find('#wall').append(el('div', { class: 'halves' }, this.half.root), this.rallyBox, this.setup, this.corner);
    link.on('start', ({ player }) => { if (this.visible && player === this.player) getArena().startSwing(player, performance.now()); });
    link.on('cancel', ({ player }) => { if (this.visible && player === this.player) getArena().cancelSwing(player); });
    link.on('hit', (hit) => { if (this.visible && hit.player === this.player) this.swing(hit); });
    link.on('other way', ({ player, at }) => { if (player === this.player) this.otherWayAt = at; });
    link.on('phones', () => this.checkPhones());
    addEventListener(AIM_LEARNED, () => { if (this.visible && !this.running) this.tellAim(); });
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
    this.stage();
    this.aim.value = settings.aimBySwing() ? 'swing' : 'timing';
    this.aim.offer(AIMS);
    this.tellAim();
    requestAnimationFrame(this.frame);
  }

  /** The ball on its way, on the page's clock. The browser test reads this. */
  get coming(): Coming | null { return this.running ? this.rally.coming : null; }

  toggle(): void {
    this.sound.wake();
    if (this.running) return this.stop(`Last rally: ${this.rally.hits}. Best: ${settings.bestRally()}.`);
    if (!this.link.phone(this.player)?.connected) return this.tell(`No phone is connected. Open ${RACKET}, or connect a phone from the menu.`);
    this.running = true;
    this.stage();
    this.link.send({ type: 'playing', player: this.player, on: true, where: 'wall' });
    this.newRally(performance.now());
  }

  private stop(why = ''): void {
    if (!this.running) return;
    this.running = false;
    this.restartAt = Infinity;
    this.half.hush();
    this.half.say('');
    this.stage();
    this.rally = new WallRally();
    this.rally.leftHanded = settings.leftHanded(this.player);
    this.link.send({ type: 'playing', player: this.player, on: false, where: 'wall' });
    if (why) this.tell(why);
  }

  private newRally(now: number): void {
    this.restartAt = Infinity;
    this.rally.judge.screenDelay = settings.screenDelay();
    this.rally.start(now);
    this.markedOut = false;
    this.half.say('');
    this.showCount();
  }

  /** Shows the setting-up card or the game, and lays out the court. */
  private stage(): void {
    const { running } = this, arena = getArena();
    this.setup.hidden = running;
    this.corner.hidden = this.rallyBox.hidden = !running;
    document.body.classList.toggle('playing', running);
    this.sound.crowd(running);
    this.sound.music(running ? null : 'menu');
    arena.dress('wall', [this.player]);
    arena.film(running ? 'play' : 'menu', performance.now());
  }

  private choose(player: Player): void {
    const stopped = this.running && player !== this.player;
    if (stopped) this.stop('Phone changed. Press Start to play.');
    this.player = player;
    this.hand.value = settings.leftHanded(player) ? 'left' : 'right';
    this.hand.offer({ right: 'Right-handed', left: 'Left-handed' });
    this.rally.leftHanded = settings.leftHanded(player);
    if (this.visible) getArena().dress('wall', [player]);
    this.askFor('forehand');
    if (this.visible && !this.running && !stopped) this.tellAim();
  }

  /** Tells the detector which way the next swing will turn. */
  private askFor(side: Coming['side']): void {
    this.side = side;
    this.link.send({ type: 'settings', player: this.player, side, leftHanded: settings.leftHanded(this.player) });
  }

  private checkPhones(): void {
    if (!this.visible) return;
    const connected = this.link.phones.filter((p) => p.connected), wanted = connected.map((p) => `${p.player}${p.info.model}`).join();
    if (this.shownPhones !== wanted) {
      this.shownPhones = wanted;
      if (connected.length && !connected.some((p) => p.player === this.player) && !this.running) this.choose(connected[0].player);
      this.phones.value = String(this.player);
      this.phones.offer(Object.fromEntries(connected.map((p) => [String(p.player), `${NAMES[p.player]}: ${p.info.model.replace(/^\S+ (?=\S)/, '')}`])), 'None connected');
      if (connected.length && !this.running) this.tellAim();
    }
    if (this.running && !connected.some((p) => p.player === this.player)) this.stop(`The phone disconnected. Open ${RACKET}, then press Start.`);
  }

  private swing(hit: Hit): void {
    const { player, swing, at, power, speed } = hit, read = aimOfHit(this.link, hit);
    let aim: number | null = null;
    const { side } = this, { leftHanded } = this.rally, judged = this.running ? this.rally.swing(at, power, read && ((ballSide, error) => (aim = read(ballSide, error)))) : null;
    this.lastSwing = { at, power, error: judged?.error ?? 0 };
    if (judged) {
      const { verdict, error } = judged;
      this.link.send({ type: 'buzz', player, milliseconds: verdict === 'perfect' ? 45 : 30, strength: Math.round(120 + 135 * power) });
      this.sound.hit(power, verdict === 'perfect', 0);
      const spot = this.rally.ball(at);
      if (spot) getArena().hit(player, player === 1 ? spot : turn(spot), power, verdict === 'perfect', performance.now());
      this.half.hush();
      this.half.judged(verdict, error, power, aim);
    } else {
      this.sound.whoosh(0);
      if (!this.running) this.tell(`Swing: ${Math.round(speed)}° a second, power ${Math.round(power * 100)}%.`);
    }
    this.link.record({ player, swing, at, verdict: judged?.verdict ?? 'no ball', error: judged?.error ?? null, power, speed, side, leftHanded, during: this.running ? 'wall' : 'wall, stopped', ...(aim === null ? {} : { aim }) });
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
          this.half.ask(event.side, this.rally.leftHanded);
          this.showCount();
          break;
        case 'bounce':
          this.sound.bounce(0);
          if (Math.abs(event.spot.z) < 18) {
            const { x, z } = this.player === 1 ? event.spot : turn(event.spot), out = this.rally.over === 'out' && !this.markedOut;
            // The bounce that lost the rally is marked in red.
            this.markedOut ||= out;
            getArena().effects.bounce(x, z, !out, now);
          }
          break;
        case 'wall': this.sound.wall(); break;
        case 'net': this.sound.bounce(0); break;
        case 'over': this.lost(event.fault, event.hits, now); break;
      }
    }
    drawWall(now, this.rally, this.player, this.running);
    requestAnimationFrame(this.frame);
  };

  private lost(fault: Fault, hits: number, now: number): void {
    const { at, power, error } = this.lastSwing, missed = this.lastComing;
    this.half.hush();
    if (fault === 'miss' && missed) {
      this.half.say('Missed', whyMissed(missed, at, this.otherWayAt));
      this.link.record({ player: this.player, swing: 0, at: missed.arrival, verdict: 'miss', error: null, power: 0, speed: 0, side: missed.side, leftHanded: this.rally.leftHanded, during: 'wall' });
    } else if (fault === 'net') this.half.say('Into the net', 'Badly timed and too soft');
    else this.half.say('Out', power > 0.8 && Math.abs(error) < 107 ? 'Too hard for that timing, so it went long' : `Too ${error < 0 ? 'early' : 'late'}, so it went wide`);
    if (hits > 4) this.sound.cheer(Math.min(1, hits * 0.05));
    if (hits > settings.bestRally()) settings.setBestRally(hits);
    this.showCount();
    this.restartAt = now + BREATHER;
  }

  private showCount(): void {
    const { hits } = this.rally;
    if (this.count.textContent !== String(hits)) { this.count.textContent = String(hits); if (hits) pop(this.count); }
    this.best.textContent = `Best ${Math.max(settings.bestRally(), hits)}`;
    if (hits && hits % 10 === 0) { getArena().stage.excite(0.8); this.sound.cheer(0.8); }
  }
  private tellAim(): void { this.tell(`Hit the ball as the ring closes on it. The wall sends every good one back.${aimNote(this.link, [this.player])}`); }
  private tell(text: string): void { this.note.textContent = text; }
}
