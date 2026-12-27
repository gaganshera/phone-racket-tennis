import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, resolve } from 'node:path';
import { devices, expect, test as base, type Page } from '@playwright/test';
import { meet } from '../shared/meet.ts';
import { HIT_AT, makeSwing, type Swing } from '../tools/made-up-swings.ts';

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg' };
/** Stands in for Netlify. Runs from dist-online, so build first: npm run build:online. */
const test = base.extend<{ site: string }>({
  site: async ({}, use) => {
    const kept = new Map<string, string>(), pages = resolve(import.meta.dirname, '..', 'dist-online');
    const server = createServer(async (request, response) => {
      const url = new URL(request.url!, 'http://localhost');
      if (url.pathname.startsWith('/api/')) {
        let body = '';
        for await (const chunk of request) body += chunk;
        const answer = await meet(new Request(url, { method: request.method, ...(body ? { body } : {}) }), { get: async (k) => kept.get(k) ?? null, set: async (k, v) => { kept.set(k, v); }, delete: async (k) => { kept.delete(k); } });
        return void response.writeHead(answer.status, Object.fromEntries(answer.headers)).end(await answer.text());
      }
      const path = url.pathname === '/' ? '/index.html' : url.pathname, file = await readFile(join(pages, path)).catch(() => null);
      response.writeHead(file ? 200 : 404, { 'content-type': TYPES[extname(path)] ?? 'text/plain' }).end(file);
    });
    await new Promise<void>((done) => server.listen(0, 'localhost', done));
    await use(`http://localhost:${(server.address() as AddressInfo).port}`);
    server.closeAllConnections();
    server.close();
  },
});

/** Makes a page's phone move: at rest, or through a swing that hits at this moment, on the wall clock. */
async function holdStill(phone: Page): Promise<void> {
  await phone.evaluate(() => {
    const D = 180 / Math.PI, moves: { from: number; motion: number[][] }[] = [];
    Object.assign(window, { moves });
    setInterval(() => {
      const now = performance.now() + performance.timeOrigin, playing = moves.find((m) => now >= m.from && now < m.from + m.motion.at(-1)![0]);
      const r = playing?.motion.findLast((m) => m[0] <= now - playing.from) ?? [0, 0, 0, 0, 9.2, 0, 3.36];
      dispatchEvent(new DeviceMotionEvent('devicemotion', { interval: 16, rotationRate: { alpha: r[1] * D, beta: r[2] * D, gamma: r[3] * D }, accelerationIncludingGravity: { x: r[4], y: r[5], z: r[6] } }));
    }, 1000 / 60);
  });
}
const swingAt = (phone: Page, hit: number, swing: Swing) =>
  phone.evaluate((m) => (window as unknown as { moves: unknown[] }).moves.push(m), { from: hit - HIT_AT, motion: makeSwing({ range: 1000, ...swing }).map((r) => [r.t, r.gx, r.gy, r.gz, r.ax, r.ay, r.az]) });

test('online: scan, connect, play a rally with a browser as the racket, and reconnect', async ({ browser, page, site }) => {
  test.setTimeout(90_000);
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  await page.goto(site);
  await page.getByRole('button', { name: 'Connect your phone' }).click();
  await expect(page.locator('#pair .code svg').first()).toBeVisible();
  await expect(page.locator('#menu')).not.toContainText('Checks');
  const link = (await page.locator('#pair .typed').first().textContent())!;

  const hand = await browser.newContext({ ...devices['Pixel 7'], channel: 'chrome' } as object), phone = await hand.newPage();
  phone.on('pageerror', (error) => problems.push(error.message));
  await phone.goto(link);
  await expect(phone.locator('#title')).toHaveText('You are Red');
  await holdStill(phone);
  await phone.getByRole('button', { name: 'Start' }).click();
  await expect(phone.locator('#title')).toHaveText('Red: ready', { timeout: 20_000 });
  await expect(page.locator('#connection')).toContainText('Red connected');

  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Practice wall' }).click();
  await expect(page.locator('#wall .setup')).toContainText('Red aims by timing until you do aim practice');
  await page.waitForTimeout(1500);
  await page.locator('#wall').getByRole('button', { name: 'Start' }).click();
  let after = 0;
  for (let n = 1; n <= 4; n++) {
    const ball = await page.waitForFunction((from) => { const { coming } = window.tennis.wall; return coming && coming.arrival + performance.timeOrigin > from ? { side: coming.side, at: coming.arrival + performance.timeOrigin } : null; }, after, { polling: 5 });
    const { side, at } = (await ball.jsonValue())!;
    after = at + 300;
    await swingAt(phone, at, { side, speed: 800, backswing: 0 });
    await expect(page.locator('#wall .count')).toHaveText(String(n));
    await expect(page.locator('#wall .verdict')).toHaveText('Perfect');
  }
  await page.locator('#wall').getByRole('button', { name: 'Stop' }).click();

  // The computer's page is refreshed: same room, so the phone finds it again by itself.
  await page.reload();
  await expect(page.locator('#connection')).toContainText('Red not connected');
  await expect(page.locator('#connection')).toContainText('Red connected', { timeout: 30_000 });
  expect(problems).toEqual([]);
  await hand.close();
});

test('online: a phone is told to open the game on a computer', async ({ browser, site }) => {
  const hand = await browser.newContext({ ...devices['iPhone 15'] }), phone = await hand.newPage();
  await phone.goto(site);
  await expect(phone.locator('#loading')).toContainText('on a computer');
  await phone.goto(`${site}/racket.html`);
  await expect(phone.locator('#title')).toHaveText('Open the game on a computer');
  await expect(phone.getByRole('button', { name: 'Start' })).toBeHidden();
  await hand.close();
});
