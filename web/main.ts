import type { Info } from '../shared/link.ts';
import { AimPage } from './aim.ts';
import { keepAimsFresh } from './aiming.ts';
import { Checks } from './checks.ts';
import { el, find, NAMES } from './dom.ts';
import { MacLink } from './link.ts';
import { getArena } from './look/arena.ts';
import { MatchPage } from './match.ts';
import { buildPairPage, type PairInfo } from './pair.ts';
import { Play } from './play.ts';
import { settings } from './settings.ts';
import { Sound } from './sound.ts';
import { ONLINE } from './store.ts';
import { drawIdle } from './views.ts';
import { Wall } from './wall.ts';

const PAGES = ['menu', 'pair', 'match', 'wall', 'aim', 'play', 'checks'] as const;
type Page = (typeof PAGES)[number];

// Written out, so that the local build leaves all of it out.
const online = import.meta.env.MODE === 'online' ? await import('./online/start.ts') : null;
if (online?.isPhone()) {
  find('#loading').replaceChildren(el('strong', {}, 'Phantom Open'), el('p', {}, `Your phone is the racket, so the game goes on a bigger screen. Open ${location.host} on a computer, then scan the code it shows.`));
  await new Promise(() => {});
}
/** The game on this Mac: the racket app's codes, and where to get the app. */
async function atHome(): Promise<{ link: MacLink; pairing: PairInfo }> {
  const info = (await (await fetch('/api/info')).json()) as Info;
  const below = el('div', { class: 'card app' },
    info.hasApp && el('div', { class: 'code', innerHTML: info.appCode }),
    el('div', {}, el('h2', {}, 'First time on this phone?'),
      info.hasApp
        ? el('p', {}, 'Scan this with the phone\'s camera to download the racket app, then open the download to install it. The phone must be on the same Wi-Fi as this Mac.')
        : el('p', {}, 'The racket app hasn\'t been built. Run android/build-app.sh, then restart the game.'),
      info.hasApp && el('p', { class: 'typed' }, info.appLink)));
  return { link: new MacLink(), pairing: { players: info.players, how: 'In the racket app, tap Scan the code. After that it reconnects by itself.', below } };
}
const { link, pairing } = online ? await online.goOnline() : await atHome();
// The boards in the stadium are painted with this font, so it must be there first.
await document.fonts.load("800 40px 'Saira Variable'");
const sound = new Sound(), arena = getArena();
document.body.prepend(arena.stage.canvas);
buildPairPage(link, pairing);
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
  ONLINE && go('Connect your phone', 'pair'), go('Play the computer', 'match', () => settings.setMatchChoice('mode', 'computer')), go('Two players', 'match', () => settings.setMatchChoice('mode', 'two')), go('Practice wall', 'wall'), go('Aim practice', 'aim'), go('Warm-up', 'play'),
  el('hr'), !ONLINE && go('Connect phones', 'pair', undefined, true), !ONLINE && go('Checks', 'checks', undefined, true))));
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
show(PAGES.includes(asked) && !(ONLINE && asked === 'checks') ? asked : 'menu');
requestAnimationFrame(() => requestAnimationFrame(() => find('#loading').classList.add('done')));

// For the browser test.
Object.assign(window, { tennis: { link, play, wall, match, aim, arena, sound } });
