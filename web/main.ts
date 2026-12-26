import type { Info } from '../shared/link.ts';
import { Checks } from './checks.ts';
import { el, find, NAMES } from './dom.ts';
import { Link } from './link.ts';
import { MatchPage } from './match.ts';
import { buildPairPage } from './pair.ts';
import { Play } from './play.ts';
import { Sound } from './sound.ts';
import { Wall } from './wall.ts';

const PAGES = ['pair', 'match', 'wall', 'play', 'checks'] as const;
type Page = (typeof PAGES)[number];

const info = (await (await fetch('/api/info')).json()) as Info;
const link = new Link(), sound = new Sound();
buildPairPage(link, info);
const play = new Play(link, sound);
const checks = new Checks(link, sound, play), wall = new Wall(link, sound), match = new MatchPage(link, sound);

function show(page: Page): void {
  for (const name of PAGES) {
    find(`#${name}`).hidden = name !== page;
    const button = find(`nav [data-page="${name}"]`);
    if (name === page) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
  }
  if (page !== 'checks') checks.leave();
  wall.show(page === 'wall');
  match.show(page === 'match');
  play.activate(page !== 'wall' && page !== 'match');
  play.show(page === 'play');
  history.replaceState(null, '', `${location.search}#${page}`);
}
for (const button of document.querySelectorAll<HTMLButtonElement>('nav button')) {
  button.onclick = () => { sound.wake(); show(button.dataset.page as Page); button.blur(); };
}
link.on('phones', () => {
  const status = find('#connection');
  if (!link.connected) return status.replaceChildren('The game has stopped. Run npm start.');
  status.replaceChildren(...([1, 2] as const).map((p) => el('span', {}, `${p === 2 ? ' · ' : ''}${NAMES[p]} ${link.phone(p)?.connected ? 'connected' : 'not connected'}`)));
});
const asked = location.hash.slice(1) as Page;
show(PAGES.includes(asked) ? asked : 'pair');

// For the browser test.
Object.assign(window, { tennis: { link, play, wall, match } });
