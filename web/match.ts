import { LEVELS, type LevelName } from '../shared/computer.ts';
import type { Hit } from '../shared/link.ts';
import { Match, type MatchEvent } from '../shared/match.ts';
import type { Player } from '../shared/messages.ts';
import { other } from '../shared/score.ts';
import type { Coming } from '../shared/strokes.ts';
import { AIM_LEARNED, aimNote, aimOfHit, AIMS } from './aiming.ts';
import { el, find, NAMES } from './dom.ts';
import { Choice, Half, pop } from './hud.ts';
import type { Link } from './link.ts';
import { getArena } from './look/arena.ts';
import { whyMissed } from './missed.ts';
import { settings } from './settings.ts';
import { RACKET } from './store.ts';
import { spoken, type Sound } from './sound.ts';
import { drawIdle, drawMatch } from './views.ts';

const PLAYERS = [1, 2] as const;
/** After a phone comes back, time to get ready. */
const SETTLE = 1500;

interface Person { half: Half; side: Coming['side']; last: Coming | null; swungAt: number; otherWayAt: number }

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
  /** What the court shows when no match is on: the last one, or nobody's. */
  private still = new Match();
  private shownPhones = '';
  private readonly halves: Record<Player, Person>;
  private readonly headline = el('div', { class: 'headline', role: 'status' });
  private readonly reason = el('div', { class: 'reason' });
  private readonly board = el('div', { class: 'scoreboard', hidden: true });
  private readonly lead = el('p', { class: 'lead' });
  private readonly mode = this.choice<'computer' | 'two'>('mode', 'Play', { computer: 'The computer', two: 'Two phones' });
  private readonly level = this.choice<LevelName>('level', 'Level', { easy: LEVELS.easy.name, medium: LEVELS.medium.name, hard: LEVELS.hard.name });
  private readonly length = this.choice<'2' | '3'>('length', 'Length', { 2: 'First to 2 games', 3: 'First to 3 games' });
  private readonly phone = new Choice<string>('Phone', {}, '1', () => this.arrange());
  private readonly aim = new Choice<'timing' | 'swing'>('Aim', AIMS, settings.aimBySwing() ? 'swing' : 'timing', (value) => { settings.setAimBySwing(value === 'swing'); this.arrange(); });
  private readonly hands = { 1: this.hand(1), 2: this.hand(2) };
  private readonly setup = el('div', { class: 'setup' }, el('h2', {}, 'New match'), this.lead, this.mode.root, this.level.root, this.phone.root, this.length.root, this.aim.root, this.hands[1].root, this.hands[2].root,
    el('div', { class: 'go' }, el('button', { type: 'button', class: 'main', onclick: () => this.toggle() }, 'Start match')));
  private readonly pauseButton = el('button', { type: 'button', onclick: () => this.toggle() }, 'Pause');
  private readonly corner = el('div', { class: 'corner', hidden: true }, this.pauseButton, el('button', { type: 'button', onclick: () => this.finish() }, 'End match'), el('button', { type: 'button', onclick: () => void document.documentElement.requestFullscreen() }, 'Full screen'));
  /** After a match: play the same again, or change something. */
  private readonly after = el('div', { class: 'after', hidden: true }, el('button', { type: 'button', class: 'main', onclick: () => this.toggle() }, 'Play again'), el('button', { type: 'button', onclick: () => this.finish() }, 'Change settings'));
  private readonly link: Link;
  private readonly sound: Sound;

  constructor(link: Link, sound: Sound) {
    this.link = link;
    this.sound = sound;
    const person = (player: Player): Person => ({ half: new Half(el('div', { class: 'half', 'data-player': player })), side: 'forehand', last: null, swungAt: -Infinity, otherWayAt: -Infinity });
    this.halves = { 1: person(1), 2: person(2) };
    find('#match').append(el('div', { class: 'halves' }, this.halves[1].half.root, this.halves[2].half.root), this.board, el('div', { class: 'call' }, this.headline, this.reason, this.after), this.setup, this.corner);
    link.on('start', ({ player }) => { if (this.visible && this.people.includes(player)) getArena().startSwing(player, performance.now()); });
    link.on('cancel', ({ player }) => { if (this.visible && this.people.includes(player)) getArena().cancelSwing(player); });
    link.on('hit', (hit) => { if (this.visible && this.people.includes(hit.player)) this.swing(hit); });
    link.on('other way', ({ player, at }) => { this.halves[player].otherWayAt = at; });
    link.on('phones', () => this.checkPhones());
    addEventListener(AIM_LEARNED, () => { if (this.visible && !this.match) this.arrange(); });
    addEventListener('keydown', (event) => {
      if (this.visible && event.key === ' ' && !event.repeat && !(event.target instanceof HTMLButtonElement)) { event.preventDefault(); this.toggle(); }
    });
  }

  show(visible: boolean): void {
    if (this.visible && !visible) this.finish();
    if (visible === this.visible) return;
    this.visible = visible;
    if (!visible) return;
    this.mode.value = settings.matchChoice('mode', 'computer') as 'computer' | 'two';
    this.mode.offer({ computer: 'The computer', two: 'Two phones' });
    this.aim.value = settings.aimBySwing() ? 'swing' : 'timing';
    this.aim.offer(AIMS);
    this.checkPhones();
    this.finish();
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

  private choice<T extends string>(name: string, title: string, options: Record<T, string>): Choice<T> {
    return new Choice<T>(title, options, settings.matchChoice(name, Object.keys(options)[0]) as T, (value) => { settings.setMatchChoice(name, value); this.arrange(); });
  }
  private hand(player: Player): Choice<'right' | 'left'> {
    return new Choice<'right' | 'left'>(`${NAMES[player]}'s hand`, { right: 'Right-handed', left: 'Left-handed' }, settings.leftHanded(player) ? 'left' : 'right', (value) => { settings.setLeftHanded(player, value === 'left'); this.arrange(); });
  }

  /** Lays the page out for the chosen kind of match. */
  private arrange(): void {
    const two = this.mode.value === 'two', chosen = (Number(this.phone.value) || 1) as Player;
    if (!this.match) this.people = two ? [1, 2] : [chosen];
    this.level.root.hidden = this.phone.root.hidden = two;
    for (const player of PLAYERS) {
      const playing = this.people.includes(player), hand = this.hands[player];
      this.halves[player].half.root.hidden = !playing;
      hand.root.hidden = !playing;
      hand.value = settings.leftHanded(player) ? 'left' : 'right';
      hand.offer({ right: 'Right-handed', left: 'Left-handed' });
      if (this.visible && playing) this.askFor(player, 'forehand');
    }
    this.board.classList.toggle('middle', two);
    this.lead.textContent = `Swing as the ring closes on the ball, for the serve too.${aimNote(this.link, this.people)}`;
  }

  private toggle(): void {
    this.sound.wake();
    if (!this.match) return this.begin();
    this.stoppedByHand = !this.stoppedByHand;
    if (this.stoppedByHand) this.pause('Paused', 'The point will be played again.');
    else this.resumeAt = performance.now() + 600;
    this.pauseButton.textContent = this.stoppedByHand ? 'Continue' : 'Pause';
  }

  private begin(): void {
    this.arrange();
    const missing = this.people.find((p) => !this.link.phone(p)?.connected);
    if (missing) { this.lead.textContent = `${NAMES[missing]}'s phone isn't connected. Open ${RACKET} on it, or connect it from the menu.`; return; }
    const computer = this.mode.value === 'two' ? {} : { [other(this.people[0])]: LEVELS[this.level.value] };
    this.match = new Match({ gamesToWin: Number(this.length.value), firstServer: this.people[0], computer });
    for (const player of this.people) {
      this.match.setPlayer(player, { leftHanded: settings.leftHanded(player), screenDelay: settings.screenDelay() });
      this.link.send({ type: 'playing', player, on: true, where: this.mode.value === 'two' ? 'match' : 'match, computer' });
    }
    this.stoppedByHand = false;
    this.waitingFor = null;
    this.resumeAt = Infinity;
    this.pauseButton.textContent = 'Pause';
    this.stage('match');
    this.announce('', '');
    this.match.start(performance.now());
    this.showScore();
  }

  /** What is on screen: the setting-up card, the match, or the winner. */
  private stage(what: 'setup' | 'match' | 'winner', winner: Player = 1): void {
    const arena = getArena(), now = performance.now();
    this.setup.hidden = what !== 'setup';
    this.corner.hidden = what !== 'match';
    this.after.hidden = what !== 'winner';
    this.after.parentElement!.classList.toggle('winner', what === 'winner');
    this.board.hidden = what === 'setup';
    document.body.classList.toggle('playing', what !== 'setup');
    if (what !== 'winner') { arena.dress('match', PLAYERS); arena.effects.clear(); for (const player of PLAYERS) arena.setMood(player, 'play'); }
    this.sound.crowd(what !== 'setup');
    this.sound.music(what === 'setup' ? 'menu' : what === 'winner' ? 'win' : null);
    arena.film(what === 'setup' ? 'menu' : what === 'match' ? 'play' : winner, now);
  }

  private endPlay(): void {
    if (!this.match) return;
    for (const player of this.people) this.link.send({ type: 'playing', player, on: false, where: 'match' });
    this.still = this.match;
    this.match = null;
  }

  /** Back to setting up a match. */
  private finish(): void {
    this.endPlay();
    this.still = new Match();
    for (const player of PLAYERS) { this.halves[player].half.say(''); this.halves[player].half.hush(); }
    this.arrange();
    this.announce('', '');
    this.stage('setup');
  }

  private pause(headline: string, reason: string): void {
    this.match?.pause();
    this.resumeAt = Infinity;
    for (const player of this.people) { this.halves[player].half.hush(); this.halves[player].half.say(''); }
    this.announce(headline, reason);
  }

  private checkPhones(): void {
    if (!this.visible) return;
    const connected = this.link.phones.filter((p) => p.connected), wanted = connected.map((p) => `${p.player}${p.info.model}`).join();
    if (!this.match && this.shownPhones !== wanted) {
      this.shownPhones = wanted;
      this.phone.offer(Object.fromEntries(connected.map((p) => [String(p.player), `${NAMES[p.player]}: ${p.info.model.replace(/^\S+ (?=\S)/, '')}`])), 'None connected');
      this.arrange();
    }
    if (!this.match) return;
    const missing = this.people.find((p) => !connected.some((c) => c.player === p)) ?? null;
    if (missing && missing !== this.waitingFor) this.pause(`${NAMES[missing]}'s phone disconnected`, `The match goes on when it is back. Open ${RACKET} on it.`);
    if (!missing && this.waitingFor && !this.stoppedByHand) { this.announce('Welcome back', 'The point is played again.'); this.resumeAt = performance.now() + SETTLE; }
    this.waitingFor = missing;
  }

  /** Tells a phone's detector which way its next swing will turn. */
  private askFor(player: Player, side: Coming['side']): void {
    this.halves[player].side = side;
    this.link.send({ type: 'settings', player, side, leftHanded: settings.leftHanded(player) });
  }

  private pan(player: Player): number { return this.people.length === 1 ? 0 : player === 1 ? -0.6 : 0.6; }

  private swing(hit: Hit): void {
    const { player, swing, at, power, speed } = hit, read = aimOfHit(this.link, hit);
    let aim: number | null = null;
    const person = this.halves[player], serving = this.match?.isServing(player) ?? false, judged = this.match?.swing(player, at, power, read && ((side, error) => (aim = read(side, error)))) ?? null;
    person.swungAt = at;
    if (judged) {
      const { verdict, error } = judged;
      this.link.send({ type: 'buzz', player, milliseconds: verdict === 'perfect' ? 45 : 30, strength: Math.round(120 + 135 * power) });
      this.sound.hit(power, verdict === 'perfect', this.pan(player));
      this.flash(player, at, power, verdict === 'perfect');
      person.half.hush();
      person.half.judged(verdict, error, power, aim);
    } else this.sound.whoosh(this.pan(player));
    this.link.record({
      player, swing, at, verdict: judged?.verdict ?? 'no ball', error: judged?.error ?? null, power, speed, side: person.side, leftHanded: settings.leftHanded(player),
      during: this.match ? 'match' : 'match, stopped', serving, ...(aim === null ? {} : { aim }),
    });
  }

  /** The burst where racket met ball. */
  private flash(player: Player, at: number, power: number, perfect: boolean): void {
    const spot = this.match?.ball(at);
    if (spot) getArena().hit(player, spot, power, perfect, performance.now());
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
    if (this.setup.hidden) drawMatch(now, this.match ?? this.still, this.after.hidden ? this.people : [this.people[0]]);
    else drawIdle(now);
    requestAnimationFrame(this.frame);
  };

  private happened(event: MatchEvent, now: number, match: Match): void {
    switch (event.type) {
      case 'ready':
        this.server = event.server;
        this.announce('', '');
        for (const player of PLAYERS) getArena().setMood(player, 'play');
        for (const player of this.people) this.halves[player].half.say('', player === event.server ? (event.second ? 'Second serve' : 'Your serve') : '');
        if (this.people.includes(event.server)) this.askFor(event.server, 'forehand');
        this.showScore();
        break;
      case 'coming': {
        if (!this.people.includes(event.player)) break;
        const person = this.halves[event.player];
        person.last = match.coming(event.player);
        this.askFor(event.player, event.side);
        person.half.ask(event.serving ? 'serve' : event.side, match.isLeftHanded(event.player));
        break;
      }
      case 'toss again': if (this.people.includes(event.server)) this.halves[event.server].half.say('', 'Take your time. Swing as the ring closes.'); break;
      case 'swing starts': getArena().startSwing(event.player, now, 90); break;
      case 'hit': this.sound.hit(event.power * 0.8, false, 0); this.flash(event.player, event.at, event.power * 0.7, false); break;
      case 'bounce': this.sound.bounce(0); if (!match.paused && Math.abs(event.spot.z) < 18) getArena().effects.bounce(event.spot.x, event.spot.z, event.good, now); break;
      case 'net': this.sound.bounce(0); break;
      case 'fault': this.sound.say('Fault'); this.announce('Fault', event.into === 'net' ? 'Into the net' : 'Outside the box'); break;
      case 'point': this.pointOver(event, match); break;
    }
  }

  private name(player: Player): string { return this.people.length === 2 ? NAMES[player] : player === this.people[0] ? 'You' : 'Computer'; }
  /** An umpire speaks of players by name, never to them. */
  private umpireName(player: Player): string { return NAMES[player]; }
  private belongsTo(player: Player): string { const name = this.name(player); return name === 'You' ? 'Your' : `${name}'s`; }

  private pointOver({ winner, reason, strokes, result }: Extract<MatchEvent, { type: 'point' }>, match: Match): void {
    const loser = other(winner), lost = this.halves[loser], arena = getArena(), names = { 1: this.name(1), 2: this.name(2) };
    const why = { miss: `${this.name(loser)} missed`, out: 'Out', net: 'Into the net', winner: 'Winner', ace: 'Ace', 'double fault': 'Double fault' }[reason];
    for (const player of this.people) this.halves[player].half.hush();
    if ((reason === 'miss' || reason === 'ace') && this.people.includes(loser) && lost.last) {
      lost.half.say('Missed', whyMissed(lost.last, lost.swungAt, lost.otherWayAt));
      this.link.record({ player: loser, swing: 0, at: lost.last.arrival, verdict: 'miss', error: null, power: 0, speed: 0, side: lost.last.side, leftHanded: match.isLeftHanded(loser), during: 'match' });
    }
    this.sound.cheer(result === 'match' ? 1.8 : result === 'game' ? 1.05 : Math.min(0.85, 0.3 + strokes * 0.05));
    this.showScore();
    arena.stage.excite(result === 'match' ? 1.5 : result === 'game' ? 1 : Math.min(0.95, 0.42 + strokes * 0.04));
    if (result !== 'point') { arena.setMood(winner, 'won'); arena.setMood(loser, 'lost'); }
    const { games } = match.score;
    this.link.send({ type: 'point', point: {
      opponent: this.people.length === 2 ? 'two phones' : this.level.value, winner: names[winner], reason, strokes, server: names[this.server], games: `${games[this.people[0]]}-${games[other(this.people[0])]}`, result,
    } });
    const rally = strokes > 5 ? ` after ${strokes} hits` : '';
    if (result === 'match') {
      const how = `${games[winner]}–${games[loser]}`;
      this.endPlay();
      for (const player of this.people) this.halves[player].half.say('');
      this.stage('winner', winner);
      const { x, z } = match.place(winner, performance.now()), end = winner === 1 ? 1 : -1;
      arena.effects.celebrate(end * x, end * z, performance.now());
      this.sound.say(`Game, and match, ${this.umpireName(winner)}.`);
      this.announce(this.name(winner) === 'You' ? `You win ${how}` : `${this.name(winner)} wins ${how}`, `${why}${rally}`);
    } else if (result === 'game') {
      this.announce(`${this.belongsTo(winner)} game`, `${why}${rally}`);
      this.sound.say(`Game, ${this.umpireName(winner)}.`);
    } else {
      const call = match.score.said(names);
      this.announce(call || `${this.belongsTo(winner)} point`, `${why}${rally}`);
      this.sound.say((reason === 'out' ? 'Out! ' : '') + spoken(match.score.said({ 1: this.umpireName(1), 2: this.umpireName(2) })));
    }
  }

  private showScore(): void {
    if (!this.match) return;
    const { score } = this.match;
    this.board.replaceChildren(el('table', {}, el('tbody', {}, ...PLAYERS.map((p) => el('tr', { 'data-player': p },
      el('th', { scope: 'row' }, this.name(p)), el('td', { class: 'serve' }, score.server === p && !score.winner && el('i')), el('td', { class: 'games' }, score.games[p]), !score.winner && el('td', { class: 'points' }, score.shown(p)))))));
  }
  private announce(headline: string, reason: string): void {
    this.headline.textContent = headline;
    this.reason.textContent = reason;
    if (headline) pop(this.headline);
  }
}
