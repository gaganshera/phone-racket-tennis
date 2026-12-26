import { LEVELS, type LevelName } from '../shared/computer.ts';
import type { Hit } from '../shared/link.ts';
import { Match, type MatchEvent } from '../shared/match.ts';
import type { Player } from '../shared/messages.ts';
import { other } from '../shared/score.ts';
import type { Coming } from '../shared/strokes.ts';
import { el, find, NAMES, offBy } from './dom.ts';
import type { Link } from './link.ts';
import { MatchView } from './matchView.ts';
import { whyMissed } from './missed.ts';
import { settings } from './settings.ts';
import type { Sound } from './sound.ts';

const PLAYERS = [1, 2] as const;
/** After a phone comes back, time to get ready. */
const SETTLE = 1500;

interface Half { root: HTMLElement; verdict: HTMLElement; detail: HTMLElement; cue: HTMLElement; side: Coming['side']; last: Coming | null; swungAt: number; otherWayAt: number }

/** A match: two phones on a split screen, or one phone against the computer on the whole screen. */
export class MatchPage {
  private match: Match | null = null;
  private visible = false;
  /** The players with phones. */
  private people: Player[] = [1, 2];
  private waitingFor: Player | null = null;
  private resumeAt = Infinity;
  private stoppedByHand = false;
  private server: Player = 1;
  private lastFrame = 0;
  private readonly idle = new Match();
  private readonly view = new MatchView(find<HTMLCanvasElement>('#match-court'));
  private readonly halves: Record<Player, Half>;
  private readonly headline = el('div', { class: 'headline', role: 'status' });
  private readonly reason = el('div', { class: 'reason' });
  private readonly board = el('div', { class: 'scoreboard', hidden: true });
  private readonly mode = this.choice('mode', { computer: 'Against the computer', two: 'Two phones' });
  private readonly level = this.choice('level', { easy: LEVELS.easy.name, medium: LEVELS.medium.name, hard: LEVELS.hard.name });
  private readonly length = this.choice('length', { 2: 'First to 2 games', 3: 'First to 3 games' });
  private readonly phone = el('select', { 'aria-label': 'Phone', onchange: () => this.arrange() });
  private readonly left = { 1: this.leftBox(1), 2: this.leftBox(2) };
  private readonly startButton = el('button', { type: 'button', class: 'main', onclick: () => this.toggle() }, 'Start match');
  private readonly endButton = el('button', { type: 'button', hidden: true, onclick: () => this.finish('Match ended', 'Press Start match for a new one.') }, 'End match');
  private readonly setup: HTMLElement;
  private readonly link: Link;
  private readonly sound: Sound;

  constructor(link: Link, sound: Sound) {
    this.link = link;
    this.sound = sound;
    const half = (player: Player): Half => {
      const verdict = el('div', { class: 'verdict' }), detail = el('div', { class: 'detail' }), cue = el('div', { class: 'cue', hidden: true });
      return { root: el('div', { class: 'player', 'data-player': player }, verdict, detail, cue), verdict, detail, cue, side: 'forehand', last: null, swungAt: -Infinity, otherWayAt: -Infinity };
    };
    this.halves = { 1: half(1), 2: half(2) };
    this.setup = el('span', { class: 'setup' }, this.mode, this.level, el('label', {}, 'Phone', this.phone), this.length, this.left[1].label, this.left[2].label);
    find('#match').append(el('div', { class: 'halves' }, this.halves[1].root, this.halves[2].root), this.board, el('div', { class: 'call' }, this.headline, this.reason),
      el('div', { class: 'controls' }, this.setup, this.startButton, this.endButton, el('button', { type: 'button', onclick: () => void find('#match').requestFullscreen() }, 'Full screen')));
    link.on('start', ({ player }) => { if (this.visible && this.people.includes(player)) this.view.startSwing(player, performance.now(), this.match?.isServing(player) ?? false); });
    link.on('cancel', ({ player }) => this.view.cancelSwing(player));
    link.on('hit', (hit) => { if (this.visible && this.people.includes(hit.player)) this.swing(hit); });
    link.on('other way', ({ player, at }) => { this.halves[player].otherWayAt = at; });
    link.on('phones', () => this.checkPhones());
    addEventListener('keydown', (event) => {
      if (this.visible && event.key === ' ' && !event.repeat && !(event.target instanceof HTMLButtonElement)) { event.preventDefault(); this.toggle(); }
    });
  }

  show(visible: boolean): void {
    if (this.visible && !visible && this.match) this.finish('', '');
    if (visible === this.visible) return;
    this.visible = visible;
    if (!visible) return;
    this.checkPhones();
    this.arrange();
    this.announce('', 'Swing as the ring closes on the ball, for the serve too.');
    requestAnimationFrame(this.frame);
  }

  /** The next ball a person should hit, on the page's clock. The browser test reads this. */
  get next(): { player: Player; side: Coming['side']; arrival: number; serving: boolean } | null {
    for (const player of this.people) {
      const coming = this.match?.coming(player);
      if (coming) return { player, side: coming.side, arrival: coming.arrival, serving: this.match!.isServing(player) };
    }
    return null;
  }

  private choice(name: string, options: Record<string, string>): HTMLSelectElement {
    const select = el('select', { 'aria-label': name[0].toUpperCase() + name.slice(1) }, ...Object.entries(options).map(([value, text]) => el('option', { value }, text)));
    select.value = settings.matchChoice(name, name === 'length' ? '2' : Object.keys(options)[0]);
    select.onchange = () => { settings.setMatchChoice(name, select.value); this.arrange(); };
    return select;
  }
  private leftBox(player: Player) {
    const box = el('input', { type: 'checkbox', onchange: () => { settings.setLeftHanded(player, box.checked); this.arrange(); } }), text = el('span');
    return { box, text, label: el('label', {}, box, text) };
  }

  /** Lays the page out for the chosen kind of match. */
  private arrange(): void {
    const two = this.mode.value === 'two', chosen = (Number(this.phone.value) || 1) as Player;
    if (!this.match) this.people = two ? [1, 2] : [chosen];
    this.level.hidden = two;
    this.phone.parentElement!.hidden = two;
    for (const player of PLAYERS) {
      const playing = this.people.includes(player), { box, text, label } = this.left[player];
      this.halves[player].root.hidden = !playing;
      label.hidden = !playing;
      text.textContent = two ? `${NAMES[player]} is left-handed` : 'Left-handed';
      box.checked = settings.leftHanded(player);
      if (this.visible && playing) this.askFor(player, 'forehand');
    }
  }

  private toggle(): void {
    this.sound.wake();
    if (!this.match) return this.begin();
    this.stoppedByHand = !this.stoppedByHand;
    if (this.stoppedByHand) this.pause('Paused', 'The point will be played again.');
    else this.resumeAt = performance.now() + 600;
    this.startButton.textContent = this.stoppedByHand ? 'Continue' : 'Pause';
  }

  private begin(): void {
    this.arrange();
    const missing = this.people.find((p) => !this.link.phone(p)?.connected);
    if (missing) return this.announce(`${NAMES[missing]}'s phone isn't connected`, 'Open the racket app, or pair the phone on the Pair page.');
    const computer = this.mode.value === 'two' ? {} : { [other(this.people[0])]: LEVELS[this.level.value as LevelName] };
    this.match = new Match({ gamesToWin: Number(this.length.value), firstServer: this.people[0], computer });
    for (const player of this.people) {
      this.match.setPlayer(player, { leftHanded: settings.leftHanded(player), screenDelay: settings.screenDelay() });
      this.link.send({ type: 'playing', player, on: true, where: this.mode.value === 'two' ? 'match' : 'match, computer' });
    }
    this.stoppedByHand = false;
    this.waitingFor = null;
    this.resumeAt = Infinity;
    this.startButton.textContent = 'Pause';
    this.endButton.hidden = false;
    this.setup.hidden = true;
    this.board.hidden = false;
    this.announce('', '');
    this.match.start(performance.now());
    this.showScore();
  }

  private finish(headline: string, reason: string): void {
    for (const player of this.people) { this.link.send({ type: 'playing', player, on: false, where: 'match' }); this.say(player, '', ''); this.halves[player].cue.hidden = true; }
    this.match = null;
    this.startButton.textContent = 'Start match';
    this.endButton.hidden = true;
    this.setup.hidden = false;
    this.arrange();
    this.announce(headline, reason);
  }

  private pause(headline: string, reason: string): void {
    this.match?.pause();
    this.resumeAt = Infinity;
    for (const player of this.people) { this.halves[player].cue.hidden = true; this.say(player, '', ''); }
    this.announce(headline, reason);
  }

  private checkPhones(): void {
    if (!this.visible) return;
    const connected = this.link.phones.filter((p) => p.connected), wanted = connected.map((p) => `${p.player}${p.info.model}`).join();
    if (!this.match && this.phone.dataset.shown !== wanted) {
      const before = this.phone.value;
      this.phone.dataset.shown = wanted;
      this.phone.replaceChildren(...(connected.length ? connected.map((p) => el('option', { value: String(p.player) }, `${NAMES[p.player]}: ${p.info.model}`)) : [el('option', { value: '1' }, 'None connected')]));
      if (connected.some((p) => String(p.player) === before)) this.phone.value = before;
      this.arrange();
    }
    if (!this.match) return;
    const missing = this.people.find((p) => !connected.some((c) => c.player === p)) ?? null;
    if (missing && missing !== this.waitingFor) this.pause(`${NAMES[missing]}'s phone disconnected`, 'The match goes on when it is back. Open the racket app on it.');
    if (!missing && this.waitingFor && !this.stoppedByHand) { this.announce('Welcome back', 'The point is played again.'); this.resumeAt = performance.now() + SETTLE; }
    this.waitingFor = missing;
  }

  /** Tells a phone's detector which way its next swing will turn. */
  private askFor(player: Player, side: Coming['side']): void {
    this.halves[player].side = side;
    this.link.send({ type: 'settings', player, side, leftHanded: settings.leftHanded(player) });
  }

  private pan(player: Player): number { return this.people.length === 1 ? 0 : player === 1 ? -0.6 : 0.6; }

  private swing({ player, swing, at, power, speed }: Hit): void {
    const half = this.halves[player], serving = this.match?.isServing(player) ?? false, judged = this.match?.swing(player, at, power) ?? null;
    half.swungAt = at;
    if (judged) {
      const { verdict, error } = judged;
      this.link.send({ type: 'buzz', player, milliseconds: verdict === 'perfect' ? 45 : 30, strength: Math.round(120 + 135 * power) });
      this.sound.hit(power, verdict === 'perfect', this.pan(player));
      half.cue.hidden = true;
      this.say(player, verdict === 'perfect' ? 'Perfect' : verdict === 'early' ? 'Early' : 'Late', `${offBy(error)} · power ${Math.round(power * 100)}%`);
    } else this.sound.whoosh(this.pan(player));
    this.link.record({
      player, swing, at, verdict: judged?.verdict ?? 'no ball', error: judged?.error ?? null, power, speed, side: half.side, leftHanded: settings.leftHanded(player),
      during: this.match ? 'match' : 'match, stopped', serving,
    });
  }

  private readonly frame = (): void => {
    if (!this.visible) return;
    const now = performance.now(), { match } = this;
    if (match) {
      // After a pause, such as a covered window, play the point again rather than losing it unseen.
      if (this.lastFrame && now - this.lastFrame > 1000 && !match.paused) { match.pause(); this.resumeAt = now + 600; }
      if (now >= this.resumeAt && !this.waitingFor) { this.resumeAt = Infinity; this.announce('', ''); match.resume(now); }
      for (const event of match.update(now)) this.happened(event, now, match);
    }
    this.lastFrame = now;
    this.view.draw(now, this.match ?? this.idle, this.people);
    requestAnimationFrame(this.frame);
  };

  private happened(event: MatchEvent, now: number, match: Match): void {
    switch (event.type) {
      case 'ready':
        this.server = event.server;
        this.announce('', '');
        for (const player of this.people) this.say(player, '', player === event.server ? (event.second ? 'Second serve' : 'Your serve') : '');
        if (this.people.includes(event.server)) this.askFor(event.server, 'forehand');
        this.showScore();
        break;
      case 'coming': {
        if (!this.people.includes(event.player)) break;
        const half = this.halves[event.player];
        half.last = match.coming(event.player);
        this.askFor(event.player, event.side);
        half.cue.textContent = event.serving ? 'Serve' : event.side === 'forehand' ? 'Forehand' : 'Backhand';
        half.cue.className = `cue ${(event.side === 'forehand') !== match.isLeftHanded(event.player) ? 'right' : 'left'}`;
        half.cue.hidden = false;
        break;
      }
      case 'toss again': this.say(event.server, '', 'Take your time. Swing as the ring closes.'); break;
      case 'swing starts': this.view.startSwing(event.player, now, match.isServing(event.player)); break;
      case 'hit': this.sound.hit(event.power * 0.8, event.verdict === 'perfect', 0); break;
      case 'bounce': this.sound.bounce(0); if (!match.paused) this.view.markSpot(event.spot, now, event.good); break;
      case 'net': this.sound.bounce(0); break;
      case 'fault': this.announce('Fault', event.into === 'net' ? 'Into the net' : 'Outside the box'); break;
      case 'point': this.pointOver(event, match); break;
    }
  }

  private name(player: Player): string { return this.people.length === 2 ? NAMES[player] : player === this.people[0] ? 'You' : 'Computer'; }
  private belongsTo(player: Player): string { const name = this.name(player); return name === 'You' ? 'Your' : `${name}'s`; }

  private pointOver({ winner, reason, strokes, result }: Extract<MatchEvent, { type: 'point' }>, match: Match): void {
    const loser = other(winner), lost = this.halves[loser], names = { 1: this.name(1), 2: this.name(2) };
    const why = { miss: `${this.name(loser)} missed`, out: 'Out', net: 'Into the net', winner: 'Winner', ace: 'Ace', 'double fault': 'Double fault' }[reason];
    for (const player of this.people) this.halves[player].cue.hidden = true;
    if ((reason === 'miss' || reason === 'ace') && this.people.includes(loser) && lost.last) {
      this.say(loser, 'Missed', whyMissed(lost.last, lost.swungAt, lost.otherWayAt));
      this.link.record({ player: loser, swing: 0, at: lost.last.arrival, verdict: 'miss', error: null, power: 0, speed: 0, side: lost.last.side, leftHanded: match.isLeftHanded(loser), during: 'match' });
    }
    if (this.people.length === 1 || result !== 'point') this.sound.point(this.people.length === 2 || winner === this.people[0]);
    this.showScore();
    const { games } = match.score;
    this.link.send({ type: 'point', point: {
      opponent: this.people.length === 2 ? 'two phones' : this.level.value, winner: names[winner], reason, strokes, server: names[this.server], games: `${games[this.people[0]]}-${games[other(this.people[0])]}`, result,
    } });
    const rally = strokes > 5 ? ` after ${strokes} hits` : '';
    if (result === 'match') {
      const how = `${games[winner]}–${games[loser]}`;
      this.finish(this.name(winner) === 'You' ? `You win ${how}` : `${this.name(winner)} wins ${how}`, `${why}${rally}. Press Start match to play again.`);
    } else if (result === 'game') this.announce(`${this.belongsTo(winner)} game`, `${why}${rally}`);
    else this.announce(match.score.said(names) || `${this.belongsTo(winner)} point`, `${why}${rally}`);
  }

  private showScore(): void {
    if (!this.match) return;
    const { score } = this.match;
    this.board.replaceChildren(el('table', {}, el('tbody', {}, ...PLAYERS.map((p) => el('tr', { 'data-player': p },
      el('th', { scope: 'row' }, this.name(p)), el('td', { class: 'serve' }, score.server === p && !score.winner ? '●' : ''), el('td', { class: 'games' }, score.games[p]), el('td', { class: 'points' }, score.winner ? '' : score.shown(p)))))));
  }
  private say(player: Player, verdict: string, detail: string): void { this.halves[player].verdict.textContent = verdict; this.halves[player].detail.textContent = detail; }
  private announce(headline: string, reason: string): void { this.headline.textContent = headline; this.reason.textContent = reason; }
}
