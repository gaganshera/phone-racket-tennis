import { FAIR, readAim, shareRight, teach, type Lesson, type Taught } from '../shared/aim.ts';
import { AimDrill, TARGET, type Task } from '../shared/drill.ts';
import type { Hit } from '../shared/link.ts';
import type { Player } from '../shared/messages.ts';
import { turn } from '../shared/strokes.ts';
import type { Side } from '../shared/swing.ts';
import { learnAim, swingDecides } from './aiming.ts';
import { el, find, NAMES } from './dom.ts';
import { Choice, Half, pop } from './hud.ts';
import type { Link } from './link.ts';
import { getArena } from './look/arena.ts';
import { settings, type AimMemory } from './settings.ts';
import { RACKET, saveAimRound } from './store.ts';
import type { Sound } from './sound.ts';
import { drawIdle, drawWall } from './views.ts';

/** `?quick` shortens the practice to try the page out. */
const QUICK = new URLSearchParams(location.search).has('quick');
/** Balls for each side and each target: to learn from, then to test on. */
const LESSONS = QUICK ? 3 : 10, TESTS = QUICK ? 1 : 5;
/** From this share of test swings going the right way, aiming by swing is worth using. */
const GOOD = 0.85;
const SIDES: Side[] = ['forehand', 'backhand'];

/** Aim practice: the player aims at a target, and the game learns what their aimed swings look like. */
export class AimPage {
  private drill = new AimDrill(LESSONS, TESTS);
  private running = false;
  private visible = false;
  private player: Player = 1;
  private lastFrame = 0;
  private shownPhones = '';
  private lessons: Lesson[] = [];
  private taught: Record<Side, Taught> | null = null;
  private proof = { forehand: { right: 0, of: 0 }, backhand: { right: 0, of: 0 } };
  private readonly half = new Half(el('div', { class: 'half' }));
  private readonly headline = el('div', { class: 'headline', role: 'status' });
  private readonly reason = el('div', { class: 'reason' });
  private readonly call = el('div', { class: 'call aim' }, this.headline, this.reason);
  private readonly note = el('p', { class: 'lead' });
  private readonly result = el('div', { class: 'result', hidden: true });
  private readonly phones = new Choice<string>('Phone', {}, '1', (value) => this.choose(Number(value) as Player));
  private readonly hand = new Choice<'right' | 'left'>('Hand', { right: 'Right-handed', left: 'Left-handed' }, 'right', (value) => { settings.setLeftHanded(this.player, value === 'left'); this.choose(this.player); });
  private readonly startButton = el('button', { type: 'button', class: 'main', onclick: () => this.start() }, 'Start');
  private readonly setup = el('div', { class: 'setup' }, el('h2', {}, 'Aim practice'), this.note, this.result, this.phones.root, this.hand.root, el('div', { class: 'go' }, this.startButton));
  private readonly corner = el('div', { class: 'corner', hidden: true }, el('button', { type: 'button', onclick: () => this.stop() }, 'Stop'));
  private readonly link: Link;
  private readonly sound: Sound;

  constructor(link: Link, sound: Sound) {
    this.link = link;
    this.sound = sound;
    find('#aim').append(el('div', { class: 'halves' }, this.half.root), this.call, this.setup, this.corner);
    link.on('start', ({ player }) => { if (this.running && player === this.player) getArena().startSwing(player, performance.now()); });
    link.on('cancel', ({ player }) => { if (this.running && player === this.player) getArena().cancelSwing(player); });
    link.on('hit', (hit) => { if (this.running && hit.player === this.player) this.swing(hit); });
    link.on('phones', () => this.checkPhones());
  }

  /** The next ball, on the page's clock. The browser test reads this. */
  get next(): { side: Side; target: number; arrival: number } | null {
    const { coming, task } = this.drill;
    return this.running && coming && task ? { side: task.side, target: task.target, arrival: coming.arrival } : null;
  }

  show(visible: boolean): void {
    if (this.visible && !visible) this.stop();
    if (visible === this.visible) return;
    this.visible = visible;
    if (!visible) return;
    this.shownPhones = '';
    if (!this.link.phone(this.player)?.connected) this.player = this.link.phones.find((p) => p.connected)?.player ?? this.player;
    this.choose(this.player);
    this.checkPhones();
    this.stage();
    requestAnimationFrame(this.frame);
  }

  private choose(player: Player): void {
    this.player = player;
    this.hand.value = settings.leftHanded(player) ? 'left' : 'right';
    this.hand.offer({ right: 'Right-handed', left: 'Left-handed' });
    this.showMemory();
  }
  private checkPhones(): void {
    if (!this.visible) return;
    const connected = this.link.phones.filter((p) => p.connected), wanted = connected.map((p) => `${p.player}${p.info.model}`).join();
    if (this.shownPhones !== wanted) {
      this.shownPhones = wanted;
      if (connected.length && !connected.some((p) => p.player === this.player) && !this.running) this.choose(connected[0].player);
      this.phones.value = String(this.player);
      this.phones.offer(Object.fromEntries(connected.map((p) => [String(p.player), `${NAMES[p.player]}: ${p.info.model.replace(/^\S+ (?=\S)/, '')}`])), 'None connected');
      if (!this.running) this.showMemory();
    }
    if (this.running && !connected.some((p) => p.player === this.player)) { this.stop(); this.note.textContent = `The phone disconnected, so the practice stopped. Open ${RACKET} and start again.`; }
  }

  /** Says how it went last time with this phone and hand. */
  private showMemory(): void {
    const phone = this.link.phone(this.player), memory = phone ? settings.aim(phone.device, settings.leftHanded(this.player)) : null;
    this.note.textContent = `Swing towards the glowing target, as you naturally would. The game learns from ${LESSONS * 4} swings, then tests itself on ${TESTS * 4} new ones. About 3 minutes.`;
    this.result.hidden = !memory;
    if (memory) this.report(memory);
  }
  private report(memory: AimMemory): void {
    const { proof, rounds } = memory;
    const right = proof.forehand.right + proof.backhand.right, of = proof.forehand.of + proof.backhand.of, share = shareRight(proof);
    const verdict = share >= GOOD ? 'It can read your aim' : share >= FAIR ? 'It reads your aim most of the time' : 'It can\'t read your aim reliably';
    const advice = share >= GOOD ? 'Worth using in a match.' : share >= FAIR ? 'Playable, but some shots will go the wrong way.' : 'Aiming by timing will serve you better.';
    this.result.replaceChildren(el('h3', {}, verdict), el('p', {}, `Judging each swing without having learned from it, it was right for ${right} of ${of}: forehand ${Math.round((proof.forehand.right / proof.forehand.of) * 100)}%, backhand ${Math.round((proof.backhand.right / proof.backhand.of) * 100)}%. ${advice}${rounds > 1 ? ` Learned from ${rounds} rounds.` : ' Another round would teach it more.'}`),
      el('div', { class: 'aims' }, ...([['By timing', false], ['By swing', true]] as const).map(([text, on]) => {
        const button = el('button', { type: 'button', class: swingDecides(memory) === on ? 'main' : '' }, `Aim ${text.toLowerCase()}`);
        button.onclick = () => { settings.setAimBySwing(on); this.showMemory(); };
        return button;
      })));
    this.startButton.textContent = 'Practise again';
  }

  private start(): void {
    this.sound.wake();
    if (!this.link.phone(this.player)?.connected) { this.note.textContent = `No phone is connected. Open ${RACKET}, or connect a phone from the menu.`; return; }
    this.drill = new AimDrill(LESSONS, TESTS);
    this.drill.leftHanded = settings.leftHanded(this.player);
    this.drill.judge.screenDelay = settings.screenDelay();
    this.lessons = [];
    this.taught = null;
    this.proof = { forehand: { right: 0, of: 0 }, backhand: { right: 0, of: 0 } };
    this.running = true;
    this.stage();
    this.announce('Get ready', 'Aim for the glowing target');
    this.drill.start(performance.now());
  }
  private stop(): void {
    this.running = false;
    this.half.say('');
    this.half.hush();
    this.announce('', '');
    getArena().showTarget(null, this.player);
    if (this.visible) { this.stage(); this.showMemory(); }
  }
  private stage(): void {
    const { running } = this, arena = getArena();
    this.setup.hidden = running;
    this.corner.hidden = !running;
    document.body.classList.toggle('playing', running);
    this.sound.crowd(running);
    this.sound.music(running ? null : 'menu');
    arena.dress(running ? 'wall' : 'menu', running ? [this.player] : [1, 2]);
    arena.film(running ? 'play' : 'menu', performance.now());
  }

  private swing(hit: Hit): void {
    const { player, at, power, shape } = hit, found = this.drill.swing(at), now = performance.now();
    if (!found || !shape) return this.sound.whoosh(0);
    const { task, error, verdict } = found, lesson: Lesson = { side: task.side, target: task.target, shape, error };
    let across: number = task.target;
    if (task.test) {
      // The first test ball: everything there is to learn from has been hit.
      this.taught ??= Object.fromEntries(SIDES.map((side) => [side, teach(this.lessons.filter((l) => l.side === side))])) as Record<Side, Taught>;
      across = readAim(this.taught[task.side], shape, error);
      const right = Math.sign(across) === task.target, proof = this.proof[task.side];
      proof.of++;
      if (right) proof.right++;
      this.half.say(right ? 'Right way' : 'Wrong way', `Read as ${across < 0 ? 'left' : 'right'}, you aimed ${task.target < 0 ? 'left' : 'right'}`);
      if (right) this.sound.cheer(0.3);
    } else this.half.judged(verdict, error, power);
    this.lessons.push(lesson);
    const spot = this.drill.ball(at);
    this.drill.send(at, across, power);
    this.link.send({ type: 'buzz', player, milliseconds: 35, strength: Math.round(120 + 135 * power) });
    this.sound.hit(power, verdict === 'perfect', 0);
    if (spot) getArena().hit(player, player === 1 ? spot : turn(spot), power, verdict === 'perfect', now);
    this.half.hush();
    this.link.record({ player, swing: hit.swing, at, verdict, error, power, speed: hit.speed, side: task.side, leftHanded: this.drill.leftHanded, during: task.test ? 'aim test' : 'aim practice', target: task.target, aim: across });
  }

  private readonly frame = (): void => {
    if (!this.visible) return;
    const now = performance.now();
    if (!this.running) drawIdle(now);
    else {
      // After a pause, such as a covered window, the balls in the air are gone. Start over rather than learn from a mess.
      if (this.lastFrame && now - this.lastFrame > 1500) { this.stop(); this.note.textContent = 'The game was hidden for a moment, so the practice stopped. Start again when you are ready.'; }
      for (const event of this.drill.update(now)) {
        if (event.type === 'coming') this.ask(event.task);
        else if (event.type === 'bounce') { const s = this.player === 1 ? event.spot : turn(event.spot); this.sound.bounce(0); getArena().effects.bounce(s.x, s.z, true, now); }
        else if (event.type === 'missed') this.half.say('Missed', 'That one comes back later');
        else this.finish();
      }
      if (this.running) drawWall(now, this.drill, this.player, true);
    }
    this.lastFrame = now;
    requestAnimationFrame(this.frame);
  };

  private ask(task: Task): void {
    this.link.send({ type: 'settings', player: this.player, side: task.side, leftHanded: this.drill.leftHanded });
    this.half.ask(task.side, this.drill.leftHanded);
    const where = task.target < 0 ? '← Left' : 'Right →';
    if (this.headline.textContent !== where) pop(this.headline);
    this.headline.textContent = where;
    this.reason.textContent = `${task.test ? 'Test' : 'Learning'}: ball ${this.drill.hit + 1} of ${this.drill.total}`;
    getArena().showTarget(task.target * TARGET.x, this.player, TARGET.z);
  }

  private finish(): void {
    const phone = this.link.phone(this.player)!, { proof, lessons } = this, { leftHanded } = this.drill;
    this.sound.cheer(1);
    this.stop();
    const round = { check: 'Aim practice', date: new Date().toISOString(), quick: QUICK, pretend: phone.info.pretend === true, model: phone.info.model, device: phone.device, leftHanded, proof, lessons };
    // Once it is saved, learn again from every round so far.
    void saveAimRound(round).then(() => learnAim(phone.device, leftHanded)).then(() => { if (this.visible && !this.running) this.showMemory(); })
      .catch(() => { this.note.textContent = 'This round could not be saved. Is the game still running?'; });
  }
  private announce(headline: string, reason: string): void { this.headline.textContent = headline; this.reason.textContent = reason; }
}
