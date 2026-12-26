import { TIMING, type Verdict } from '../shared/judge.ts';
import type { Coming } from '../shared/strokes.ts';
import { el, offBy } from './dom.ts';

/** Plays an element's pop again, even if it is still going. */
export function pop(element: HTMLElement): void {
  element.classList.remove('pop');
  void element.offsetWidth;
  element.classList.add('pop');
}

/** What one player sees over their view: how the last hit went, and what to hit next. */
export class Half {
  readonly root: HTMLElement;
  private readonly words: HTMLElement;
  private readonly verdict = el('div', { class: 'verdict' });
  private readonly marker = el('i');
  private readonly meter = el('div', { class: 'meter', hidden: true }, this.marker);
  private readonly detail = el('div', { class: 'detail' });
  private readonly cue = el('div', { class: 'cue', hidden: true });

  constructor(root: HTMLElement) {
    this.root = root;
    this.words = el('div', { class: 'say' }, this.verdict, this.meter, this.detail);
    root.append(this.words, this.cue);
  }

  say(verdict: string, detail = ''): void {
    this.verdict.textContent = verdict;
    this.verdict.className = 'verdict';
    this.detail.textContent = detail;
    this.meter.hidden = true;
    this.words.classList.remove('passing');
    if (verdict) pop(this.verdict);
  }

  /** Perfect, Early or Late, with a meter that shows by how much. */
  judged(verdict: Verdict, error: number, power: number, aim: number | null = null): void {
    this.say(verdict === 'perfect' ? 'Perfect' : verdict === 'early' ? 'Early' : 'Late', `${offBy(error)} · power ${Math.round(power * 100)}%${aim === null ? '' : ` · aimed ${Math.abs(aim) < 0.25 ? 'middle' : aim < 0 ? 'left' : 'right'}`}`);
    this.verdict.classList.toggle('perfect', verdict === 'perfect');
    this.meter.hidden = false;
    // Gone before the next ball arrives, so it is never in the way.
    void this.words.offsetWidth;
    this.words.classList.add('passing');
    this.marker.style.left = `${50 + (Math.max(-1, Math.min(1, error / TIMING.window)) * 50)}%`;
  }

  /** What to hit next, on the side the ball comes to. */
  ask(what: Coming['side'] | 'serve', leftHanded: boolean): void {
    const right = (what !== 'backhand') !== leftHanded;
    this.cue.textContent = what === 'serve' ? 'Serve' : what === 'forehand' ? 'Forehand' : 'Backhand';
    this.cue.className = `cue ${right ? 'right' : 'left'}${what === 'backhand' ? ' back' : ''}`;
    this.cue.hidden = false;
  }
  hush(): void { this.cue.hidden = true; }
}

/** One choice from a few, as a row of buttons. */
export class Choice<T extends string> {
  readonly root: HTMLFieldSetElement;
  private readonly row = el('div', { class: 'choices' });
  private readonly name: string;
  private readonly changed: (value: T) => void;
  value: T;

  constructor(title: string, options: Record<T, string>, value: T, changed: (value: T) => void) {
    this.name = `choice-${title.toLowerCase().replaceAll(' ', '-')}`;
    this.value = value;
    this.changed = changed;
    this.root = el('fieldset', {}, el('legend', {}, title), this.row);
    this.offer(options);
  }

  /** Shows these options. If the chosen one is gone, the first takes its place. */
  offer(options: Record<T, string>, none = ''): void {
    const entries = Object.entries(options) as [T, string][];
    if (entries.length && !(this.value in options)) this.value = entries[0][0];
    this.row.replaceChildren(...(entries.length ? entries.map(([value, text]) => {
      const input = el('input', { type: 'radio', name: this.name, value, checked: value === this.value });
      input.onchange = () => { this.value = value; this.changed(value); };
      return el('label', {}, input, el('span', {}, text));
    }) : [el('div', { class: 'none' }, none)]));
  }
}
