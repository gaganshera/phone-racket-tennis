import { aimOf, BallJudge, type Ball } from '../shared/judge.ts';
import type { Hit } from '../shared/link.ts';
import type { Player } from '../shared/messages.ts';
import type { Side } from '../shared/swing.ts';
import { BOUNCE_AT, SplitScreen } from './court.ts';
import { el, find, NAMES } from './dom.ts';
import type { Link } from './link.ts';
import { settings } from './settings.ts';
import type { Sound } from './sound.ts';

/** Milliseconds between balls, and how long each takes to arrive. Both first guesses. */
const BEAT = 2600;
const FLIGHT = 1500;
const PLAYERS: Player[] = [1, 2];

interface Court {
  judge: BallJudge; ball: Ball | null; bounced: boolean; side: Side; leftHanded: boolean;
  balls: number; hits: number; perfect: number;
  verdict: HTMLElement; detail: HTMLElement; score: HTMLElement;
}

/** The one-ball test: a ball to each player on a steady beat. */
export class Play {
  running = false;
  /** False while the wall or a match has the phones. */
  active = true;
  /** What recordings of these swings are labelled with, such as a check's name. */
  during = 'play';
  private readonly screen: SplitScreen;
  private readonly courts: Record<Player, Court>;
  private nextArrival = 0;
  private ballId = 0;
  private visible = false;
  private readonly startButton: HTMLButtonElement;
  private readonly link: Link;
  private readonly sound: Sound;

  constructor(link: Link, sound: Sound) {
    this.link = link;
    this.sound = sound;
    this.screen = new SplitScreen(find<HTMLCanvasElement>('#court'));
    const make = (player: Player): Court => {
      const verdict = el('div', { class: 'verdict' }), detail = el('div', { class: 'detail' }), score = el('div', { class: 'score' });
      find(`.half[data-player="${player}"]`).append(el('div', { class: 'who' }, NAMES[player]), verdict, detail, score);
      return {
        judge: new BallJudge(), ball: null, bounced: false, side: 'forehand', leftHanded: settings.leftHanded(player),
        balls: 0, hits: 0, perfect: 0, verdict, detail, score,
      };
    };
    this.courts = { 1: make(1), 2: make(2) };
    this.startButton = el('button', { type: 'button', class: 'main', onclick: () => this.toggle() }, 'Start');
    this.buildControls();
    for (const player of PLAYERS) this.apply(player);
    link.on('start', ({ player }) => this.screen.views[player].startSwing(performance.now()));
    link.on('cancel', ({ player }) => this.screen.views[player].cancelSwing());
    link.on('hit', (hit) => { if (this.active) this.swing(hit); });
    link.on('phones', () => this.showScores());
    addEventListener('keydown', (event) => {
      if (!this.visible || event.repeat || event.metaKey || event.ctrlKey || (event.target instanceof HTMLInputElement && event.target.type === 'number')) return;
      if (event.key === 'q') this.switchSide(1);
      else if (event.key === 'p') this.switchSide(2);
      else if (event.key === ' ' && !(event.target instanceof HTMLButtonElement)) { event.preventDefault(); this.toggle(); }
    });
  }

  /** Gives this page the phones back after the wall, which sets the side ball by ball. */
  activate(active: boolean): void {
    if (active && !this.active) for (const player of PLAYERS) {
      this.courts[player].leftHanded = settings.leftHanded(player);
      find<HTMLInputElement>(`#left-${player}`).checked = settings.leftHanded(player);
      this.apply(player);
    }
    this.active = active;
  }

  show(visible: boolean): void {
    this.visible = visible;
    if (!visible && this.running) this.toggle();
    if (visible) requestAnimationFrame(this.frame);
  }

  /** Arrival times still to come for a player, on the page's clock. The browser test reads these. */
  arrivals(player: Player): number[] { const ball = this.courts[player].ball; return this.running && ball ? [ball.arrival] : []; }

  settingsOf(player: Player): { side: Side; leftHanded: boolean } { const { side, leftHanded } = this.courts[player]; return { side, leftHanded }; }

  toggle(): void {
    this.sound.wake();
    this.running = !this.running;
    this.startButton.textContent = this.running ? 'Stop' : 'Start';
    this.nextArrival = performance.now() + FLIGHT + 600;
    for (const player of PLAYERS) if (this.link.phone(player)?.connected) this.link.send({ type: 'playing', player, on: this.running, where: 'warm-up' });
    for (const player of PLAYERS) {
      const court = this.courts[player];
      court.judge.clear();
      court.ball = null;
      if (this.running) { court.balls = court.hits = court.perfect = 0; this.say(court, '', ''); }
    }
    this.showScores();
  }

  private buildControls(): void {
    const delay = el('input', { type: 'number', min: '0', max: '300', step: '5', value: String(settings.screenDelay()) });
    const setDelay = () => {
      const value = Math.max(0, Math.min(300, Number(delay.value) || 0));
      settings.setScreenDelay(value);
      for (const player of PLAYERS) this.courts[player].judge.screenDelay = value;
    };
    delay.onchange = setDelay;
    setDelay();
    const forPlayer = (player: Player) => {
      const left = el('input', { type: 'checkbox', id: `left-${player}`, checked: this.courts[player].leftHanded });
      left.onchange = () => { this.courts[player].leftHanded = left.checked; settings.setLeftHanded(player, left.checked); this.apply(player); };
      return [
        el('button', { type: 'button', id: `side-${player}`, title: `Key ${player === 1 ? 'Q' : 'P'}`, onclick: () => this.switchSide(player) }),
        el('label', {}, left, `${NAMES[player]} is left-handed`),
      ];
    };
    find('#controls').append(...forPlayer(1), this.startButton, el('label', {}, 'Screen delay', delay, 'ms'), ...forPlayer(2));
  }

  private switchSide(player: Player): void {
    const court = this.courts[player];
    court.side = court.side === 'forehand' ? 'backhand' : 'forehand';
    this.apply(player);
  }

  private apply(player: Player): void {
    const { side, leftHanded } = this.courts[player];
    this.link.send({ type: 'settings', player, side, leftHanded });
    this.screen.views[player].setSide(side, leftHanded);
    find(`#side-${player}`).textContent = `${NAMES[player]}: ${side} (${player === 1 ? 'Q' : 'P'})`;
  }

  private swing(hit: Hit): void {
    const { player, swing, at, speed, power } = hit, court = this.courts[player];
    const judged = this.running ? court.judge.swing(at) : null;
    const pan = player === 1 ? -0.6 : 0.6;
    if (judged) {
      const { verdict, error } = judged;
      this.link.send({ type: 'buzz', player, milliseconds: verdict === 'perfect' ? 45 : 30, strength: Math.round(120 + 135 * power) });
      if (this.visible) this.sound.hit(power, verdict === 'perfect', pan);
      this.screen.views[player].hitBall(at, aimOf(error), power);
      court.ball = null;
      court.balls++;
      court.hits++;
      if (verdict === 'perfect') court.perfect++;
      const off = Math.round(Math.abs(error));
      this.say(court, verdict === 'perfect' ? 'Perfect' : verdict === 'early' ? 'Early' : 'Late', `${off} ms ${error < 0 ? 'early' : 'late'} · power ${Math.round(power * 100)}%`);
      this.showScores();
    } else if (this.visible) {
      this.sound.whoosh(pan);
      if (!this.running) this.say(court, 'Swing', `${Math.round(speed)}°/s · power ${Math.round(power * 100)}%`);
    }
    const { side, leftHanded } = court;
    this.link.record({
      player, swing, at, verdict: judged?.verdict ?? 'no ball', error: judged?.error ?? null, power, speed, side, leftHanded, during: this.running ? 'play' : this.during,
    });
  }

  private readonly frame = () => {
    if (!this.visible) return;
    const now = performance.now();
    // After a pause, such as a covered window, start a fresh beat rather than catching up.
    if (this.running && now > this.nextArrival + BEAT) this.nextArrival = now + FLIGHT;
    const launch = this.running && now >= this.nextArrival - FLIGHT;
    for (const player of PLAYERS) {
      const court = this.courts[player];
      for (const ball of court.judge.missed(now)) {
        court.balls++;
        if (court.ball === ball) court.ball = null;
        this.say(court, 'Miss', '');
        const { side, leftHanded } = court;
        this.link.record({ player, swing: 0, at: ball.arrival, verdict: 'miss', error: null, power: 0, speed: 0, side, leftHanded, during: 'play' });
        this.showScores();
      }
      if (launch) {
        court.ball = { id: ++this.ballId, arrival: this.nextArrival };
        court.bounced = false;
        court.judge.add(court.ball);
      }
      const since = court.ball ? now - (court.ball.arrival - FLIGHT) : 0;
      if (court.ball && !court.bounced && since > FLIGHT * BOUNCE_AT) {
        court.bounced = true;
        this.sound.bounce(player === 1 ? -0.6 : 0.6);
      }
      this.screen.views[player].update(now, court.ball ? { sinceLaunch: since, flightTime: FLIGHT } : null);
    }
    if (launch) this.nextArrival += BEAT;
    this.screen.draw();
    requestAnimationFrame(this.frame);
  };

  private say(court: Court, verdict: string, detail: string): void { court.verdict.textContent = verdict; court.detail.textContent = detail; }

  private showScores(): void {
    for (const player of PLAYERS) {
      const { balls, hits, perfect, score } = this.courts[player];
      score.textContent = this.link.phone(player)?.connected ? (balls ? `${hits} of ${balls} hit, ${perfect} perfect` : 'Phone ready') : 'No phone. Pair one on the Pair page.';
    }
  }
}
