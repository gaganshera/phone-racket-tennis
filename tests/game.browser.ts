import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test as base, type Page } from '@playwright/test';
import { startServer, type Running } from '../server/server.ts';
import type { AimPage } from '../web/aim.ts';
import type { Link } from '../web/link.ts';
import type { Play } from '../web/play.ts';
import type { MatchPage } from '../web/match.ts';
import type { Wall } from '../web/wall.ts';
import { PretendPhone } from '../tools/pretend-phone.ts';

declare global { interface Window { tennis: { link: Link; play: Play; wall: Wall; match: MatchPage; aim: AimPage } } }
type Game = Running & { folder: string; phone(player: 1 | 2, more?: object): PretendPhone };

const test = base.extend<{ game: Game }>({
  // Runs from dist, so build first: npm run build.
  game: async ({}, use) => {
    const folder = await mkdtemp(join(tmpdir(), 'racket-browser-')), phones: PretendPhone[] = [];
    const running = await startServer({ root: resolve(import.meta.dirname, '..'), data: folder, webPort: 0, udpPort: 0, address: '127.0.0.1' });
    await use({
      ...running, folder,
      phone(player, more = {}) { const made = new PretendPhone({ port: running.info.udpPort, key: running.key, player, ...more }).start(); phones.push(made); return made; },
    });
    for (const phone of phones) phone.stop();
    await running.close();
    await rm(folder, { recursive: true, force: true });
  },
});

/** The next ball's arrival on this test's clock. Both run on one Mac, so wall time joins them. */
async function nextBall(page: Page, player: 1 | 2, after: number): Promise<number> {
  const wall = await page.waitForFunction(([who, from]) => {
    const [arrival] = window.tennis.play.arrivals(who as 1 | 2);
    return arrival !== undefined && arrival + performance.timeOrigin > from && arrival - performance.now() > 1050 ? arrival + performance.timeOrigin : null;
  }, [player, after + performance.timeOrigin] as const, { polling: 10 });
  return (await wall.jsonValue())! - performance.timeOrigin;
}
const half = (page: Page, player: 1 | 2) => page.locator(`#play .half[data-player="${player}"]`);

test('pair, hit, miss, disconnect and reconnect', async ({ page, game }) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
  await page.goto(`${game.url}#pair`);
  await expect(page.locator('#pair .code svg').first()).toBeVisible();
  const red = game.phone(1), blue = game.phone(2, { delay: 10, jitter: 20, loss: 0.1, clockAhead: -900, device: 77 });
  await expect(page.locator('#connection')).toHaveText(/Red connected.*Blue connected/);
  await expect(page.locator('#pair .card[data-player="2"]')).toContainText('2000°/s');

  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Warm-up' }).click();
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Start' }).click();
  let ball = await nextBall(page, 1, 0);
  red.swingAt(ball);
  blue.swingAt(ball - 80);
  await expect(half(page, 1).locator('.verdict')).toHaveText('Perfect');
  await expect(half(page, 2).locator('.verdict')).toHaveText('Early');
  expect(red.buzzes).toHaveLength(1);

  ball = await nextBall(page, 1, ball + 500);
  blue.swingAt(ball + 80);
  await expect(half(page, 2).locator('.verdict')).toHaveText('Late');
  await expect(half(page, 1).locator('.verdict')).toHaveText('Miss');
  await expect(half(page, 1).locator('.score')).toHaveText('1 of 2 hit, 1 perfect');

  // Too slow to count as a hit, but recorded, so the detector can be tuned.
  ball = await nextBall(page, 1, ball + 500);
  red.swingAt(ball, { speed: 200, backswing: 80 });
  await expect(half(page, 1).locator('.score')).toHaveText('1 of 3 hit, 1 perfect');

  blue.stop();
  await expect(page.locator('#connection')).toHaveText(/Red connected.*Blue not connected/);
  const again = game.phone(2, { device: 77 });
  await expect(page.locator('#connection')).toHaveText(/Red connected.*Blue connected/);
  await page.waitForTimeout(1500);
  ball = await nextBall(page, 2, ball + 500);
  again.swingAt(ball);
  await expect(half(page, 2).locator('.verdict')).toHaveText('Perfect');
  await page.waitForTimeout(800);
  const [file] = await readdir(join(game.folder, 'recordings'));
  const lines = (await readFile(join(game.folder, 'recordings', file), 'utf8')).trim().split('\n').map((l) => JSON.parse(l));
  // Each recording must hold its own swing: it starts 1.2 s before the hit, so the fastest moment is 1.2 s in.
  for (const { motion } of lines) {
    const fastest = motion.reduce((best: number[], r: number[]) => (Math.hypot(r[1], r[3]) > Math.hypot(best[1], best[3]) ? r : best));
    expect(Math.abs(fastest[0] - motion[0][0] - 1200)).toBeLessThan(20);
  }
  expect(lines.map((l) => `${l.player} ${l.verdict}`).sort()).toEqual(['1 miss', '1 perfect', '2 early', '2 late', '2 perfect']);
  expect(problems).toEqual([]);
});

test('practice wall: a rally on both sides, then a miss', async ({ page, game }) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  const blue = game.phone(2, { delay: 5, jitter: 10, loss: 0.05 });
  await page.goto(`${game.url}#wall`);
  await expect(page.locator('#wall .setup')).toContainText('Blue: phone 2');
  // The swing decides unless told otherwise, but this phone has had no aim practice.
  await expect(page.locator('#wall').getByRole('radio', { name: 'By swing' })).toBeChecked();
  await expect(page.locator('#wall .setup')).toContainText('Blue aims by timing until you do aim practice');
  await page.waitForTimeout(1500);
  await page.locator('#wall').getByRole('button', { name: 'Start' }).click();
  const sides: string[] = [];
  let after = 0;
  for (let n = 1; n <= 6; n++) {
    const ball = await page.waitForFunction((from) => {
      const { coming } = window.tennis.wall;
      return coming && coming.arrival + performance.timeOrigin > from ? { side: coming.side, at: coming.arrival + performance.timeOrigin } : null;
    }, after, { polling: 5 });
    const { side, at } = (await ball.jsonValue())!;
    after = at + 300;
    sides.push(side);
    // Aims across the court, so the wall sends the next one to the other side. No backswing: there is little time.
    blue.swingAt(at - performance.timeOrigin - 70, { side, speed: 650, backswing: 0 });
    await expect(page.locator('#wall .count')).toHaveText(String(n));
  }
  expect(new Set(sides).size).toBe(2);
  await expect(page.locator('#wall .verdict')).toHaveText('Missed');
  await expect(page.locator('#wall .detail')).toHaveText('No swing seen');
  await expect(page.locator('#wall .best')).toHaveText('Best 6');
  await page.locator('#wall').getByRole('button', { name: 'Stop' }).click();
  await page.waitForTimeout(300);
  const log = JSON.parse(await readFile(join(game.folder, 'results', 'connection.jsonl'), 'utf8'));
  expect(log).toMatchObject({ where: 'wall', pretend: true });
  expect(log.seconds).toBeGreaterThan(10);
  // The warm-up page gets its own side back.
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Warm-up' }).click();
  await page.waitForTimeout(200);
  expect(game.hub.settingsOf(2)).toEqual({ side: 'forehand', leftHanded: false });
  expect(problems).toEqual([]);
});

/** The next ball either phone should hit, once it is after this moment. Times are this test's own. */
async function nextShot(page: Page, after: number) {
  const ball = await page.waitForFunction((from) => {
    const { next } = window.tennis.match;
    return next && next.arrival + performance.timeOrigin > from ? { ...next, arrival: next.arrival + performance.timeOrigin } : null;
  }, after + performance.timeOrigin, { polling: 5 });
  const found = (await ball.jsonValue())!;
  return { ...found, arrival: found.arrival - performance.timeOrigin };
}
const chooseFor = async (page: Page, ...choices: string[]) => { for (const name of choices) await page.locator('#match').getByRole('radio', { name, exact: true }).check(); };

test('match on two phones: rally, point, disconnect and go on', async ({ page, game }) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  const phones = { 1: game.phone(1), 2: game.phone(2, { delay: 5, jitter: 10, loss: 0.05, device: 77 }) };
  await page.goto(`${game.url}#match`);
  await expect(page.locator('#connection')).toHaveText(/Red connected.*Blue connected/);
  await chooseFor(page, 'Two phones');
  await page.waitForTimeout(1500);
  await page.locator('#match').getByRole('button', { name: 'Start match' }).click();
  const who: number[] = [], points = (player: 1 | 2) => page.locator(`.scoreboard tr[data-player="${player}"] .points`);
  let after = 0;
  for (let n = 0; n < 6; n++) {
    const { player, side, arrival } = await nextShot(page, after);
    after = arrival + 200;
    who.push(player);
    phones[player].swingAt(arrival, { side, speed: 1100, backswing: 0 });
  }
  // Red serves, and they take turns. Then Red lets one go past.
  expect(who).toEqual([1, 2, 1, 2, 1, 2]);
  await expect(page.locator('#match .call .headline')).toHaveText('0–15');
  await expect(page.locator('#match .call .reason')).toHaveText('Red missed after 6 hits');
  await expect(points(2)).toHaveText('15');

  phones[2].stop();
  await expect(page.locator('#match .call .headline')).toHaveText('Blue\'s phone disconnected');
  phones[2] = game.phone(2, { device: 77 });
  await expect(page.locator('#match .half[data-player="1"] .detail')).toHaveText('Your serve', { timeout: 8000 });
  await page.waitForTimeout(1200);
  const serve = await nextShot(page, after);
  expect(serve).toMatchObject({ player: 1, serving: true });
  phones[1].swingAt(serve.arrival, { speed: 1100, backswing: 0 });
  await expect(points(1)).toHaveText('15', { timeout: 8000 });
  await expect(page.locator('#match .call .reason')).toHaveText('Ace');
  await page.locator('#match').getByRole('button', { name: 'End match' }).click();
  await expect(page.locator('#match').getByRole('button', { name: 'Start match' })).toBeVisible();
  expect(problems).toEqual([]);
});

test('match against the computer', async ({ page, game }) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  const blue = game.phone(2);
  await page.goto(`${game.url}#match`);
  await expect(page.locator('#match .setup')).toContainText('Blue: phone 2');
  await chooseFor(page, 'The computer', 'Easy', 'First to 2 games');
  await page.waitForTimeout(1500);
  await page.locator('#match').getByRole('button', { name: 'Start match' }).click();
  // Blue has the whole screen, serves first and never errs, so Easy soon does.
  await expect(page.locator('#match .half[data-player="1"]')).toBeHidden();
  await expect(page.locator('.scoreboard')).toContainText('Computer');
  let after = 0, returned = 0;
  while ((await page.locator('.scoreboard tr[data-player="2"] .points').textContent()) === '0' && returned < 14) {
    const shot = await nextShot(page, after).catch(() => null);
    if (!shot) break;
    after = shot.arrival + 200;
    if (!shot.serving) returned++;
    blue.swingAt(shot.arrival, { side: shot.side, speed: 1300, backswing: 0 });
    await page.waitForTimeout(1500);
  }
  await expect(page.locator('.scoreboard tr[data-player="2"] .points')).toHaveText('15', { timeout: 10_000 });
  expect(problems).toEqual([]);
});

test('aim practice learns, proves itself, and steers a wall rally', async ({ page, game }) => {
  test.setTimeout(100_000);
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  const red = game.phone(1);
  await page.goto(`${game.url}?quick#aim`);
  await expect(page.locator('#aim .setup')).toContainText('Red: phone 1');
  await page.waitForTimeout(1500);
  await page.locator('#aim').getByRole('button', { name: 'Start' }).click();
  let after = 0;
  for (let n = 0; n < 16; n++) {
    const ball = await page.waitForFunction((from) => {
      const { next } = window.tennis.aim;
      return next && next.arrival + performance.timeOrigin > from ? { ...next, arrival: next.arrival + performance.timeOrigin } : null;
    }, after, { polling: 5 });
    const { side, target, arrival } = (await ball.jsonValue())!;
    after = arrival + 200;
    red.swingAt(arrival - performance.timeOrigin, { side: side as 'forehand', aim: target * 0.8, speed: 900 });
  }
  await expect(page.locator('#aim .result h3')).toHaveText('It can read your aim', { timeout: 10_000 });
  await expect(page.locator('#aim .result p')).toContainText('of 16: forehand');
  const [file] = (await readdir(join(game.folder, 'results'))).filter((f) => f.includes('aim-practice'));
  expect(JSON.parse(await readFile(join(game.folder, 'results', file), 'utf8'))).toMatchObject({ pretend: true, quick: true, proof: { forehand: { right: 2, of: 2 } } });

  // At the wall, timed perfectly, only the swing can send it left. Nobody had to choose it.
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Practice wall' }).click();
  await expect(page.locator('#wall').getByRole('radio', { name: 'By swing' })).toBeChecked();
  await expect(page.locator('#wall .setup')).not.toContainText('aims by timing');
  await page.locator('#wall').getByRole('button', { name: 'Start' }).click();
  const wall = await page.waitForFunction(() => { const { coming } = window.tennis.wall; return coming ? { side: coming.side, at: coming.arrival + performance.timeOrigin } : null; }, undefined, { polling: 5 });
  const { side, at } = (await wall.jsonValue())!;
  red.swingAt(at - performance.timeOrigin, { side, aim: -0.8, speed: 900 });
  await expect(page.locator('#wall .detail')).toContainText('aimed left');
  expect(problems).toEqual([]);
});

async function openChecks(page: Page, game: Game) {
  const red = game.phone(1), blue = game.phone(2);
  await page.goto(`${game.url}?quick#checks`);
  await expect(page.locator('#connection')).toHaveText(/Red connected.*Blue connected/);
  const check = (name: string) => page.locator(`[data-check="${name}"]`);
  const saved = async (name: string) => {
    await expect(check(name)).toContainText('Saved as');
    const file = (await readdir(join(game.folder, 'results'))).find((f) => f.includes(name.toLowerCase().replaceAll(' ', '-')))!;
    return JSON.parse(await readFile(join(game.folder, 'results', file), 'utf8'));
  };
  await page.waitForTimeout(1500);
  return { red, blue, check, saved };
}

// Every result below is within its target, yet none may pass, because the phones are pretend.
test('fair phones check', async ({ page, game }) => {
  const { red, blue, check, saved } = await openChecks(page, game);

  await check('Fair phones').getByRole('button', { name: 'Start' }).click();
  const first = performance.now() + 1100;
  for (let i = 0; i < 5; i++) for (const phone of [red, blue]) phone.swingAt(first + i * 1700, { speed: 700 + i * 100 });
  await expect(check('Fair phones')).toContainText('5 of 5', { timeout: 15_000 });
  expect(await saved('Fair phones')).toMatchObject({ passed: false, withinTarget: true, pretend: true, quick: true, pairs: 5 });
});

test('swings count check', async ({ page, game }) => {
  const { blue, check, saved } = await openChecks(page, game);
  await check('Swings count').getByRole('button', { name: 'Blue' }).click();
  const beeps = performance.now() + 2000;
  for (let i = 0; i < 5; i++) blue.swingAt(beeps + i * 2500 + 300);
  await expect(check('Swings count')).toContainText('5 of 5', { timeout: 20_000 });
  expect(await saved('Swings count')).toMatchObject({ passed: false, withinTarget: true, player: 2, detected: 5, extra: 0 });
});

test('delay check', async ({ page, game }) => {
  const { red, check, saved } = await openChecks(page, game);
  await check('Delay').getByRole('button', { name: 'Start' }).click();
  red.play([0, 0, 40, -30, 0, 0].map((bump, i) => ({ t: i * 5, gx: 0, gy: 0, gz: 0, ax: 9.4, ay: 0, az: 2.8 + bump })));
  await expect(page.locator('#flash')).toBeVisible();
  await expect(check('Delay')).toContainText('1 knocks');
  await check('Delay').getByLabel('Frames from knock').fill('12');
  await check('Delay').getByRole('button', { name: 'Add' }).click();
  await check('Delay').getByRole('button', { name: 'Finish' }).click();
  const delay = await saved('Delay');
  expect(delay).toMatchObject({ passed: false, filmed: [50] });
  expect(delay.measured[0]).toBeLessThan(80);
});

test('no false swings check', async ({ page, game }) => {
  const { check, saved } = await openChecks(page, game);
  await check('No false swings').getByRole('button', { name: 'Start' }).click();
  await expect(check('No false swings')).toContainText('Saved as', { timeout: 20_000 });
  expect(await saved('No false swings')).toMatchObject({ passed: false, withinTarget: true, falseSwings: { 1: 0, 2: 0 } });
});

test('steady connection check, stopped early', async ({ page, game }) => {
  const { check, saved } = await openChecks(page, game);
  await check('Steady connection').getByRole('button', { name: 'Start' }).click();
  await page.waitForTimeout(2000);
  await check('Steady connection').getByRole('button', { name: 'Stop early' }).click();
  expect(await saved('Steady connection')).toMatchObject({ passed: false, finished: false, disconnects: 0 });
});
