import type { Info } from '../shared/link.ts';
import { AimPage } from './aim.ts';
import { keepAimsFresh } from './aiming.ts';
import { Checks } from './checks.ts';
import { el, find, NAMES } from './dom.ts';
import { Link } from './link.ts';
import { getArena } from './look/arena.ts';
import { MatchPage } from './match.ts';
import { buildPairPage } from './pair.ts';
import { Play } from './play.ts';
import { settings } from './settings.ts';
import { Sound } from './sound.ts';
import { drawIdle } from './views.ts';
import { Wall } from './wall.ts';

const PAGES = ['menu', 'pair', 'match', 'wall', 'aim', 'play', 'checks'] as const;
type Page = (typeof PAGES)[number];

const info = (await (await fetch('/api/info')).json()) as Info;
// The boards in the stadium are painted with this font, so it must be there first.
await document.fonts.load("800 40px 'Saira Variable'");
const link = new Link(), sound = new Sound(), arena = getArena();
document.body.prepend(arena.stage.canvas);
buildPairPage(link, info);
const play = new Play(link, sound), checks = new Checks(link, sound, play), wall = new Wall(link, sound), match = new MatchPage(link, sound), aim = new AimPage(link, sound);

/** These pages show the stadium behind them, with nothing going on. */
const QUIET: readonly Page[] = ['menu', 'pair', 'checks'];
let page: Page = 'menu';
let stills = 0;
const idle = (now: number): void => {
  if (!QUIET.includes(page)) return;
  // The checks measure delays, so behind them, and behind the phones page, is a still picture that costs nothing.
  if (page === 'menu' || stills++ < 3) drawIdle(now);
  requestAnimationFrame(idle);
};
addEventListener('resize', () => { stills = 0; });

function show(next: Page): void {
  const wasQuiet = QUIET.includes(page), first = document.getElementById(page)!.hidden;
  for (const name of PAGES) find(`#${name}`).hidden = name !== next;
  page = next;
  stills = 0;
  find('#back').hidden = next === 'menu';
  if (next !== 'checks') checks.leave();
  wall.show(next === 'wall');
  match.show(next === 'match');
  aim.show(next === 'aim');
  play.activate(next !== 'wall' && next !== 'match' && next !== 'aim');
  play.show(next === 'play');
  if (QUIET.includes(next)) {
    sound.crowd(false);
    sound.music(next === 'checks' ? null : 'menu');
    document.body.classList.remove('playing');
    arena.dress('menu', [1, 2]);
    arena.film('menu', performance.now());
    if (!wasQuiet || first) requestAnimationFrame(idle);
  }
  history.replaceState(null, '', `${location.search}#${next}`);
}

const go = (text: string, next: Page, before?: () => void, small = false) =>
  el('button', { type: 'button', ...(small ? { class: 'small' } : {}), onclick: () => { sound.wake(); before?.(); show(next); } }, text);
find('#menu').append(el('div', {}, el('h1', {}, 'Phantom', el('br'), 'Open', el('i')), el('p', { class: 'sub' }, 'Your phone is the racket.'), el('nav', { 'aria-label': 'Menu' },
  go('Play the computer', 'match', () => settings.setMatchChoice('mode', 'computer')), go('Two players', 'match', () => settings.setMatchChoice('mode', 'two')), go('Practice wall', 'wall'), go('Aim practice', 'aim'), go('Warm-up', 'play'),
  el('hr'), go('Connect phones', 'pair', undefined, true), go('Checks', 'checks', undefined, true))));
/** A switch in the menu that says what it is set to. */
const toggle = (text: string, get: () => boolean, set: (on: boolean) => void) => {
  const button = el('button', { type: 'button', class: 'small' }), label = () => { button.textContent = `${text}: ${get() ? 'on' : 'off'}`; };
  button.onclick = () => { set(!get()); label(); sound.wake(); };
  label();
  return button;
};
find('#menu nav').append(toggle('Music', settings.music, settings.setMusic), toggle('Umpire\'s voice', settings.umpire, settings.setUmpire));
// The first click or key anywhere lets the music start.
for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => sound.wake(), { once: true });
find('#back').onclick = () => { sound.wake(); show('menu'); };

keepAimsFresh(link);
link.on('phones', () => {
  const status = find('#connection');
  if (!link.connected) return status.replaceChildren(el('span', {}, 'The game has stopped. Run npm start.'));
  status.replaceChildren(...([1, 2] as const).map((p) => { const phone = link.phone(p); return el('span', { 'data-player': p, class: phone?.connected ? 'on' : 'off' }, `${NAMES[p]} ${phone?.connected ? 'connected' : 'not connected'}`); }));
});
const asked = location.hash.slice(1) as Page;
show(PAGES.includes(asked) ? asked : 'menu');
requestAnimationFrame(() => requestAnimationFrame(() => find('#loading').classList.add('done')));

// For the browser test.
Object.assign(window, { tennis: { link, play, wall, match, aim, arena, sound } });
