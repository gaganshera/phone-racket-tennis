import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it, type TestContext } from 'vitest';
import { WebSocket } from 'ws';
import { startServer, type Running } from '../server/server.ts';
import type { PhoneEvents } from '../server/phones.ts';
import { BallJudge } from '../shared/judge.ts';
import { PretendPhone, type PretendOptions } from '../tools/pretend-phone.ts';

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
async function until(what: () => unknown, longest = 5000): Promise<void> {
  for (const end = performance.now() + longest; !what(); await wait(10)) if (performance.now() > end) throw new Error('Waited too long');
}

type Finish = Pick<TestContext, 'onTestFinished'>;
async function start({ onTestFinished }: Finish, data?: string): Promise<Running & { data: string }> {
  const folder = data ?? await mkdtemp(join(tmpdir(), 'racket-test-'));
  if (!data) onTestFinished(() => rm(folder, { recursive: true, force: true }));
  const running = await startServer({ root: resolve(import.meta.dirname, '..'), data: folder, webPort: 0, udpPort: 0, address: '127.0.0.1' });
  let open = true;
  const close = async () => { if (open) { open = false; await running.close(); } };
  onTestFinished(close);
  return { ...running, close, data: folder };
}
function phone({ onTestFinished }: Finish, server: Running, options: Partial<PretendOptions> & { player: 1 | 2 }): PretendPhone {
  const made = new PretendPhone({ port: server.info.udpPort, key: server.key, ...options }).start();
  onTestFinished(() => made.stop());
  return made;
}
const status = (server: Running, player: 1 | 2) => server.hub.status().find((p) => p.player === player);
const ready = (server: Running, ...players: (1 | 2)[]) => until(() => players.every((p) => status(server, p)?.clockReady));
type Hit = PhoneEvents['hit'][0];
/** When a recording's fastest moment comes, in milliseconds from its start. */
const fastestAt = (motion: number[][]) => motion.reduce((best, r) => (Math.hypot(r[1], r[3]) > Math.hypot(best[1], best[3]) ? r : best))[0] - motion[0][0];

// Mostly waiting, so they overlap. Each has its own server and ports.
describe.concurrent('relay', () => {
  it('judges the same swing the same on a good and a bad connection', async (t) => {
    const server = await start(t), hits: Hit[] = [];
    server.hub.on('hit', (hit) => hits.push(hit));
    const good = phone(t, server, { player: 1, clockAhead: 9e8, clockDrift: 30 });
    const bad = phone(t, server, { player: 2, delay: 15, jitter: 25, loss: 0.2, clockAhead: -400, clockDrift: -40 });
    await ready(server, 1, 2);
    await wait(2500);
    const first = performance.now() + 1100, swings = 5, every = 1700, asked: number[] = [];
    for (let i = 0; i < swings; i++) {
      const at = first + i * every, swing = { speed: 600 + i * 150, noise: 0 };
      asked.push(at);
      good.swingAt(at, swing);
      bad.swingAt(at, swing);
    }
    await until(() => hits.length >= swings * 2, swings * every + 3000);
    await wait(200);
    for (const player of [1, 2]) expect(hits.filter((h) => h.player === player)).toHaveLength(swings);
    for (let i = 0; i < swings; i++) {
      const [a, b] = [1, 2].map((player) => hits.filter((h) => h.player === player)[i]);
      expect(Math.abs(a.at - b.at)).toBeLessThan(8);
      expect(Math.abs(a.speed / b.speed - 1)).toBeLessThan(0.02);
      for (const offset of [0, 70, -70]) {
        const verdicts = [a, b].map((hit) => { const judge = new BallJudge(); judge.add({ id: 1, arrival: asked[i] + offset }); return judge.swing(hit.at)?.verdict; });
        expect(verdicts[0]).toBe(verdicts[1]);
        expect(verdicts[0]).toBe(offset === 0 ? 'perfect' : offset > 0 ? 'early' : 'late');
      }
    }
  }, 25_000);

  it('buzzes once however many copies arrive', async (t) => {
    const server = await start(t), pretend = phone(t, server, { player: 1 });
    await ready(server, 1);
    server.hub.buzz(1, 40, 200);
    await wait(150);
    expect(pretend.buzzes).toMatchObject([{ milliseconds: 40, strength: 200 }]);
  });

  it('notices a swing the wrong way', async (t) => {
    const server = await start(t), pretend = phone(t, server, { player: 1 }), hits: number[] = [], others: number[] = [];
    server.hub.on('hit', ({ at }) => hits.push(at));
    server.hub.on('other way', ({ at }) => others.push(at));
    await ready(server, 1);
    const at = performance.now() + 1200;
    pretend.swingAt(at, { side: 'backhand', backswing: 0 });
    await until(() => others.length, 4000);
    expect(hits).toEqual([]);
    expect(Math.abs(others[0] - at)).toBeLessThan(15);
  });

  it('ignores a wrong key', async (t) => {
    const server = await start(t), stranger = phone(t, server, { player: 1, key: '0000000000000000' });
    await wait(300);
    expect(server.hub.status()).toEqual([]);
    expect(stranger.accepted).toBeNull();
  });

  it('keeps a place for its phone, unless another has just scanned the code', async (t) => {
    const server = await start(t);
    phone(t, server, { player: 1, device: 11 });
    await ready(server, 1);
    const other = phone(t, server, { player: 1, device: 22 });
    await until(() => other.accepted === false);
    expect(status(server, 1)?.device).toBe(11);
    other.stop();
    const scanned = phone(t, server, { player: 1, device: 33, claim: true });
    await until(() => scanned.accepted === true);
    expect(status(server, 1)?.device).toBe(33);
  });

  it('reconnects a phone after the game restarts, with the same key and corrections', async (t) => {
    const server = await start(t);
    const first = phone(t, server, { player: 1, device: 44 });
    await ready(server, 1);
    const page = new WebSocket(`${server.url.replace('http', 'ws')}link`);
    await new Promise((done) => page.once('open', done));
    page.send(JSON.stringify({ type: 'correct', device: 44, milliseconds: 3, speed: 1.02 }));
    await until(() => status(server, 1)?.correction.milliseconds === 3);
    await wait(100);
    first.stop();
    await server.close();
    const again = await start(t, server.data);
    expect(again.key).toBe(server.key);
    phone(t, again, { player: 1, device: 44 });
    await ready(again, 1);
    expect(status(again, 1)?.correction).toEqual({ milliseconds: 3, speed: 1.02 });
  });

  it('saves the raw motion around a swing', async (t) => {
    const server = await start(t), pretend = phone(t, server, { player: 1 });
    await ready(server, 1);
    const page = new WebSocket(`${server.url.replace('http', 'ws')}link`);
    await new Promise((done) => page.once('open', done));
    page.on('message', (bytes) => {
      const message = JSON.parse(String(bytes));
      // A page's clock may be anything. The recording must not depend on it.
      if (message.type === 'hit') page.send(JSON.stringify({ type: 'result', result: { player: 1, swing: message.swing, at: message.at + 1e7, verdict: 'perfect', error: 0 } }));
    });
    pretend.swingAt(performance.now() + 1500);
    const folder = join(server.data, 'recordings');
    await wait(2700);
    const [file] = await readdir(folder);
    const line = JSON.parse(await readFile(join(folder, file), 'utf8'));
    expect(line).toMatchObject({ pretend: true, verdict: 'perfect', model: 'Pretend phone 1' });
    expect(line.motion.length).toBeGreaterThan(320);
    expect(fastestAt(line.motion)).toBeCloseTo(1200, -1.5);
  }, 10_000);

  it('saves a swing even with no page open', async (t) => {
    const server = await start(t), pretend = phone(t, server, { player: 1 });
    await ready(server, 1);
    pretend.swingAt(performance.now() + 1500);
    const folder = join(server.data, 'recordings');
    await wait(2700);
    const [file] = await readdir(folder);
    const line = JSON.parse(await readFile(join(folder, file), 'utf8'));
    expect(line).toMatchObject({ player: 1, verdict: 'no page', side: 'forehand', leftHanded: false });
    expect(fastestAt(line.motion)).toBeCloseTo(1200, -1.5);
  }, 10_000);

  it('turns away a page from before an update', async (t) => {
    const server = await start(t), origin = server.url.slice(0, -1);
    for (const old of ['', '?page=index-old.js']) {
      const page = new WebSocket(`${server.url.replace('http', 'ws')}link${old}`, { origin }), heard: string[] = [];
      page.on('message', (bytes) => heard.push(JSON.parse(String(bytes)).type));
      await new Promise((done) => page.once('close', done));
      expect(heard).toEqual(['refresh']);
    }
  });

  it('serves the page and results to this Mac only, and refuses other sites', async (t) => {
    const server = await start(t);
    const info = await (await fetch(`${server.url}api/info`)).json();
    expect(info.players[1].link).toContain(server.key);
    expect((await fetch(`${server.url}%2e%2e/package.json`)).status).toBe(404);
    expect((await fetch(`${server.url}api/results`, { method: 'POST', body: '{}', headers: { origin: 'https://example.com' } })).status).toBe(403);
    const saved = await (await fetch(`${server.url}api/results`, { method: 'POST', body: '{"check":"Steady connection"}' })).json();
    expect(saved.file).toMatch(/^results\/.*steady-connection\.json$/);
    const outsider = new WebSocket(`${server.url.replace('http', 'ws')}link`, { origin: 'https://example.com' });
    expect(await new Promise((done) => { outsider.on('open', () => done('open')); outsider.on('error', () => done('refused')); })).toBe('refused');
  });
});
