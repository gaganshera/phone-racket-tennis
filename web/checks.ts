import { countSwings, judgeDelay, judgeFairness, judgeFalseSwings, judgeSteady, TARGETS, type Outcome } from '../shared/checks.ts';
import type { Hit } from '../shared/link.ts';
import type { Player } from '../shared/messages.ts';
import { el, find, NAMES } from './dom.ts';
import type { Link } from './link.ts';
import type { Play } from './play.ts';
import type { Sound } from './sound.ts';

/** `?quick` shortens every check to try the page out. A quick run never counts as a pass. */
const QUICK = new URLSearchParams(location.search).has('quick');
const SHORTER = QUICK ? 0.05 : 1;
const PLAYERS: Player[] = [1, 2];

interface Card { panel: HTMLElement; buttons: HTMLElement; name: string }
interface Run { stop(finished: boolean): void }

export class Checks {
  private run: Run | null = null;
  private readonly link: Link;
  private readonly sound: Sound;
  private readonly play: Play;
  private readonly list = el('div', { class: 'checks' });

  constructor(link: Link, sound: Sound, play: Play) {
    this.link = link;
    this.sound = sound;
    this.play = play;
    find('#checks').append(this.list);
    this.list.append(el('div', {}, el('h2', {}, 'Checks at home'),
      el('p', {}, 'Use these to find out what is wrong when something feels off. Each run is saved in the results folder. Keep this page in front while a check runs.'),
      QUICK && el('p', { class: 'outcome pretend' }, 'Quick mode: every check is shortened, so none can pass.')));
    this.swings();
    this.falseSwings();
    this.delay();
    this.fair();
    this.steady();
    this.feel();
  }

  /** Leaving the page ends a check early. */
  leave(): void { this.run?.stop(false); }

  private card(name: string, how: string, target: string): Card {
    const panel = el('div', { class: 'panel' }), buttons = el('div', { class: 'buttons' });
    this.list.append(el('div', { class: 'card check', 'data-check': name }, el('div', {}, el('h3', {}, name), el('p', { class: 'how' }, how), el('p', { class: 'how' }, `Target: ${target}`)), buttons, panel));
    return { panel, buttons, name };
  }

  private button(card: Card, label: string, action: () => void): void {
    card.buttons.append(el('button', { type: 'button', onclick: () => { this.sound.wake(); action(); } }, label));
  }

  private connected(...players: Player[]): boolean { return players.every((p) => this.link.phone(p)?.connected && this.link.phone(p)?.clockReady); }
  private say(card: Card, text: string): void { card.panel.replaceChildren(el('p', { class: 'outcome' }, text)); }

  /** Starts a check that shows its progress and can be stopped. `end` gives its outcome. */
  private begin(card: Card, { need, end, progress, during }: { need: Player[]; end: () => Outcome & { extra?: Node | null }; progress: () => string; during?: string }): { onStop: (undo: () => void) => void; finish: () => void } | null {
    if (!this.connected(...need)) {
      this.say(card, `Connect ${need.map((p) => NAMES[p]).join(' and ')} on the Pair page first.`);
      return null;
    }
    this.run?.stop(false);
    this.play.during = during ?? card.name;
    const text = el('p', { class: 'progress', role: 'status' }), undo: (() => void)[] = [];
    const show = () => { text.textContent = progress(); };
    const timer = setInterval(show, 100);
    const run: Run = {
      stop: (finished) => {
        if (this.run !== run) return;
        this.run = null;
        this.play.during = 'play';
        clearInterval(timer);
        for (const action of undo) action();
        const outcome = end();
        void this.finish(card, outcome, finished, outcome.extra);
      },
    };
    this.run = run;
    card.panel.replaceChildren(text, el('button', { type: 'button', onclick: () => run.stop(false) }, 'Stop early'));
    show();
    return { onStop: (action) => undo.push(action), finish: () => run.stop(true) };
  }

  private async finish(card: Card, outcome: Outcome, finished: boolean, extra?: Node | null): Promise<void> {
    const phones = this.link.phones.map(({ player, device, info, correction }) => ({ player, device, model: info.model, android: info.android, gyroscopeRange: info.gyroscopeRange, pretend: info.pretend === true, correction }));
    const pretend = phones.some((p) => p.pretend) || phones.length === 0, counts = finished && !QUICK && !pretend;
    const passed = counts && outcome.passed;
    const why = !finished ? 'Stopped early, so it doesn\'t count.' : QUICK ? 'Quick mode, so it doesn\'t count.' : pretend ? 'Done with pretend phones, so it doesn\'t count.' : passed ? 'Pass' : 'Not passed yet';
    card.panel.replaceChildren(
      el('p', { class: `outcome ${passed ? 'pass' : counts ? 'fail' : 'pretend'}` }, why),
      el('table', {}, el('tbody', {}, ...outcome.rows.map(([name, value]) => el('tr', {}, el('th', { scope: 'row' }, name), el('td', {}, value))))),
      ...(extra ? [extra] : []));
    try {
      const response = await fetch('/api/results', {
        method: 'POST',
        body: JSON.stringify({ check: card.name, date: new Date().toISOString(), passed, counts, finished, quick: QUICK, pretend, withinTarget: outcome.passed, targets: TARGETS, phones, ...outcome.numbers }),
      });
      if (!response.ok) throw new Error(String(response.status));
      card.panel.append(el('p', { class: 'note' }, `Saved as ${((await response.json()) as { file: string }).file}`));
    } catch { card.panel.append(el('p', { class: 'outcome fail' }, 'This result could not be saved. Is the game still running?')); }
  }

  private timer(until: number, tick: () => void, every: number, finish: () => void): () => void {
    const id = setInterval(() => { if (performance.now() >= until) finish(); else tick(); }, every);
    return () => clearInterval(id);
  }

  private swings(): void {
    const card = this.card('Swings count', 'One swing at each beep, 100 in all. About 4 minutes a person.', `at least ${TARGETS.swings.detected} found, none counted twice.`);
    const asked = Math.round(TARGETS.swings.asked * SHORTER);
    for (const player of PLAYERS) this.button(card, NAMES[player], () => {
      const beeps: number[] = [], hits: Hit[] = [], { every } = TARGETS.swings;
      const { side, leftHanded } = this.play.settingsOf(player);
      const running = this.begin(card, {
        need: [player], during: `Swings count (${side}, ${leftHanded ? 'left' : 'right'}-handed)`,
        end: () => { const outcome = countSwings(beeps, hits, Math.floor(asked * 0.98)); return { ...outcome, numbers: { player, side, leftHanded, ...outcome.numbers } }; },
        progress: () => `${NAMES[player]} ${side}: beep ${beeps.length} of ${asked}, ${hits.length} swings`,
      });
      if (!running) return;
      running.onStop(this.link.on('hit', (hit) => { if (hit.player === player) hits.push(hit); }));
      const first = performance.now() + 2000;
      const id = setInterval(() => {
        const next = first + beeps.length * every;
        if (performance.now() < next) return;
        if (beeps.length === asked) return running.finish();
        beeps.push(next);
        this.sound.beep(beeps.length === asked);
      }, 4);
      running.onStop(() => clearInterval(id));
    });
  }

  private falseSwings(): void {
    const { minutes } = TARGETS.falseSwings;
    const card = this.card('No false swings', `Hold the phones and walk about, wait, and make backswings for ${minutes} minutes. Don't swing forward.`, 'at most 1 swing seen on each phone.');
    this.button(card, 'Start', () => {
      const players = PLAYERS.filter((p) => this.connected(p)), counts: Partial<Record<Player, number>> = Object.fromEntries(players.map((p) => [p, 0]));
      const until = performance.now() + minutes * 60_000 * SHORTER;
      const running = this.begin(card, {
        need: players.length ? players : [1], end: () => judgeFalseSwings(counts),
        progress: () => `${this.left(until)} left, false swings: ${players.map((p) => `${NAMES[p]} ${counts[p]}`).join(', ')}`,
      });
      if (!running) return;
      running.onStop(this.link.on('hit', ({ player }) => { counts[player] = (counts[player] ?? 0) + 1; }));
      running.onStop(this.timer(until, () => {}, 100, running.finish));
    });
  }

  private delay(): void {
    const card = this.card('Delay', `Knock a phone on the table and the whole screen flashes. Film both in slow motion with the other phone, for at least ${TARGETS.delay.films} knocks. Then count the frames from each knock to its flash.`,
      `usually under ${TARGETS.delay.usual} ms, and 19 in 20 under ${TARGETS.delay.most} ms.`);
    const flash = find('#flash');
    this.button(card, 'Start', () => {
      const filmed: number[] = [], measured: number[] = [];
      const running = this.begin(card, {
        need: PLAYERS.filter((p) => this.connected(p)).slice(0, 1).concat(this.connected(1) || this.connected(2) ? [] : [1]),
        end: () => judgeDelay(filmed, measured), progress: () => `${measured.length} knocks, ${filmed.length} entered from film`,
      });
      if (!running) return;
      document.body.style.filter = 'brightness(0.25)';
      let hide = 0;
      running.onStop(this.link.on('knock', ({ at }) => {
        flash.hidden = false;
        clearTimeout(hide);
        hide = window.setTimeout(() => { flash.hidden = true; }, 150);
        // The second frame starts once the first, with the flash in it, has been drawn.
        requestAnimationFrame(() => requestAnimationFrame(() => measured.push(performance.now() - at)));
      }));
      running.onStop(() => { document.body.style.filter = ''; clearTimeout(hide); flash.hidden = true; });
      const frames = el('input', { type: 'number', min: '0', step: '1' }), rate = el('input', { type: 'number', min: '30', value: '240' });
      const form = el('form', { class: 'films' }, el('label', {}, 'Frames from knock to flash ', frames), el('label', {}, 'Film speed, frames a second ', rate),
        el('button', { type: 'submit' }, 'Add'), el('button', { type: 'button', class: 'main', onclick: running.finish }, 'Finish'));
      form.onsubmit = (event) => {
        event.preventDefault();
        if (frames.value === '' || !(Number(rate.value) >= 30)) return;
        filmed.push((Number(frames.value) / Number(rate.value)) * 1000);
        frames.value = '';
        frames.focus();
      };
      card.panel.append(form, el('p', { class: 'note' }, 'You can stop filming, watch the films back and type the frames in later, as long as this page stays open.'));
    });
  }

  private fair(): void {
    const { swings, milliseconds, power } = TARGETS.fair, asked = QUICK ? 5 : swings;
    const card = this.card('Fair phones', `Hold both phones together in one hand, facing the same way with their long sides along the racket. Rubber bands help. Make ${swings} swings.`,
      `hit times within ${milliseconds} ms and power within ${power * 100}%, for 19 swings in 20.`);
    this.button(card, 'Start', () => {
      const hits: Hit[] = [];
      const running = this.begin(card, {
        need: PLAYERS, progress: () => `Red ${hits.filter((h) => h.player === 1).length}, Blue ${hits.filter((h) => h.player === 2).length} of ${asked} swings`,
        end: () => {
          const { correction, ...outcome } = judgeFairness(hits, asked), blue = this.link.phone(2);
          const button = correction && blue ? el('button', { type: 'button' }, 'Correct the Blue phone, then run this again') : null;
          if (button && correction && blue) button.onclick = () => {
            this.link.send({ type: 'correct', device: blue.device, milliseconds: blue.correction.milliseconds + correction.milliseconds, speed: blue.correction.speed * correction.speed });
            button.disabled = true;
            button.textContent = 'Corrected. Run the check again.';
          };
          return { ...outcome, extra: button };
        },
      });
      if (!running) return;
      const [red, blue] = PLAYERS.map((p) => this.play.settingsOf(p));
      if (red.side !== blue.side || red.leftHanded !== blue.leftHanded) card.panel.append(el('p', { class: 'outcome fail' }, 'Red and Blue have different sides or hands on the Warm-up page. Make them the same first.'));
      let ending = false;
      running.onStop(this.link.on('hit', (hit) => {
        hits.push(hit);
        // Wait a moment after the last swing, for the other phone's message.
        if (!ending && PLAYERS.some((p) => hits.filter((h) => h.player === p).length >= asked)) { ending = true; setTimeout(running.finish, 600); }
      }));
    });
  }

  private steady(): void {
    const { minutes, gap } = TARGETS.steady;
    const card = this.card('Steady connection', `Swing and move about with both phones for ${minutes} minutes.`, `no gap over ${gap} ms on either phone.`);
    this.button(card, 'Start', () => {
      const until = performance.now() + minutes * 60_000 * SHORTER, longest: Partial<Record<Player, number>> = {};
      let disconnects = 0, up = new Set<Player>(PLAYERS), last = this.link.phones, skip = 2;
      const running = this.begin(card, {
        need: PLAYERS, end: () => judgeSteady(last, disconnects, longest),
        progress: () => `${this.left(until)} left, longest gap: ${PLAYERS.map((p) => `${NAMES[p]} ${Math.round(longest[p] ?? 0)} ms`).join(', ')}`,
      });
      if (!running) return;
      this.link.send({ type: 'reset gaps' });
      running.onStop(this.link.on('phones', ({ phones }) => {
        // The first reports may have been on their way before the reset.
        if (skip-- > 0) return;
        const now = new Set(phones.filter((p) => p.connected).map((p) => p.player));
        for (const player of up) if (!now.has(player)) disconnects++;
        up = now;
        if (phones.length) last = phones;
        for (const p of phones) longest[p.player] = Math.max(longest[p.player] ?? 0, p.longestGap);
      }));
      running.onStop(this.timer(until, () => {}, 100, running.finish));
    });
  }

  private feel(): void {
    const card = this.card('Feel', 'Both play, swap phones and play again. Then each says which phone felt better, without telling the other first.', 'neither can tell which phone is better.');
    this.button(card, 'Answer', () => {
      const names = PLAYERS.map((p) => this.link.phone(p)?.info.model ?? `The ${NAMES[p]} phone`);
      const ask = (person: string) => el('select', { 'aria-label': `${person}'s answer` }, ...['Choose…', 'I can\'t tell', ...names].map((text) => el('option', {}, text)));
      const first = ask('First player'), second = ask('Second player');
      const save = el('button', { type: 'button', class: 'main' }, 'Save');
      save.onclick = () => {
        const answers = [first, second].map((s) => s.selectedIndex);
        if (answers.includes(0)) return;
        void this.finish(card, {
          passed: answers.every((a) => a === 1), rows: [['First player', first.value], ['Second player', second.value]], numbers: { answers: [first.value, second.value] },
        }, true);
      };
      card.panel.replaceChildren(el('div', { class: 'films' }, el('label', {}, 'First player ', first), el('label', {}, 'Second player ', second), save));
    });
  }

  private left(until: number): string {
    const seconds = Math.max(0, Math.ceil((until - performance.now()) / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }
}
