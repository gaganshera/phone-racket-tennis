import { randomBytes } from 'node:crypto';
import { appendFile, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, sep } from 'node:path';
import QRCode from 'qrcode';
import { WebSocket, WebSocketServer } from 'ws';
import type { Info, SwingResult, ToPage, ToServer } from '../shared/link.ts';
import { pairingLink, type Player } from '../shared/messages.ts';
import { powerOf } from '../shared/swing.ts';
import { PhoneHub, type Correction } from './phones.ts';

const PLAYERS: Player[] = [1, 2];
export const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.mp3': 'audio/mpeg', '.woff2': 'font/woff2', '.json': 'application/json',
};
/** If the usual web port is busy, try this many after it. The phones don't use it to play, so it may move. */
const PORTS_TO_TRY = 20;
/** A missed ball is recorded only if the phone turned at least this fast, in radians per second. */
const LEAST_MOVEMENT = 2;
/** Wait this long before recording, in milliseconds, so the follow-through is in it. */
const FOLLOW_THROUGH = 600;
/** Play shorter than this, in seconds, says too little about the connection to log. */
const SHORTEST_SESSION = 10;
/** Aiming learns from this many of the latest practice rounds. Swings change over time. */
const AIM_ROUNDS = 5;

export interface Options { root: string; data?: string; webPort?: number; udpPort?: number; address?: string }
export interface Running { hub: PhoneHub; info: Info; key: string; url: string; close(): Promise<void> }

/** This Mac's address on the home network. Wi-Fi (en0) first. */
export function homeAddress(): string {
  const found = Object.entries(networkInterfaces())
    .flatMap(([name, list]) => (list ?? []).filter((a) => a.family === 'IPv4' && !a.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)).map((a) => ({ name, address: a.address })));
  return (found.find((a) => a.name === 'en0') ?? found.find((a) => a.name.startsWith('en')) ?? found[0])?.address ?? '127.0.0.1';
}

interface Saved { key: string; corrections: Record<string, Correction> }
async function loadSaved(file: string): Promise<Saved> {
  try {
    const saved = JSON.parse(await readFile(file, 'utf8')) as Saved;
    if (/^[0-9a-f]{16}$/.test(saved.key)) return { key: saved.key, corrections: saved.corrections ?? {} };
  } catch { /* First run. */ }
  return { key: randomBytes(8).toString('hex'), corrections: {} };
}

const code = (text: string) => QRCode.toString(text, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' });
const isThisMac = (request: IncomingMessage) => /^(::1|(::ffff:)?127\.)/.test(request.socket.remoteAddress ?? '');
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');

export async function startServer({ root, data = root, webPort = 8000, udpPort = 8001, address = homeAddress() }: Options): Promise<Running> {
  const savedFile = join(data, '.pairing.json'), appFile = join(root, 'android', 'racket.apk'), pages = join(root, 'dist');
  await mkdir(join(data, 'recordings'), { recursive: true });
  await mkdir(join(data, 'results'), { recursive: true });
  const saved = await loadSaved(savedFile);
  const save = () => writeFile(savedFile, JSON.stringify(saved, null, 2) + '\n');
  await save();

  const hub = new PhoneHub(saved.key, new Map(Object.entries(saved.corrections).map(([device, c]) => [Number(device), c])));
  const listeningUdp = await hub.listen(udpPort);
  /** The page's script is named after its contents, so its name says which version a page is. */
  const pageVersion = /assets\/(index-[^"]+\.js)/.exec(await readFile(join(pages, 'index.html'), 'utf8').catch(() => ''))?.[1] ?? null;
  const recording = join(data, 'recordings', `${stamp()}.jsonl`);

  const respond = (response: ServerResponse, status: number, body: string | Buffer = '', type = 'text/plain') =>
    response.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }).end(body);

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const path = decodeURIComponent(new URL(request.url ?? '/', 'http://mac').pathname);
    if (path === '/app') {
      try {
        const app = await readFile(appFile);
        response.writeHead(200, {
          'content-type': 'application/vnd.android.package-archive', 'content-disposition': 'attachment; filename="tennis-racket.apk"', 'content-length': app.length,
        }).end(app);
      } catch { respond(response, 404, 'The app has not been built yet. Run android/build-app.sh.'); }
      return;
    }
    // Everything else, the pairing key included, is only for this Mac's own browser.
    if (!isThisMac(request)) return void respond(response, 403, 'Open this page on the Mac itself. Phones only need /app.');
    if (path === '/api/info') return void respond(response, 200, JSON.stringify(info), TYPES['.json']);
    if (path === '/api/aim') {
      // Every practice round with this phone in this hand, oldest first, so the game keeps learning from all of them.
      const query = new URL(request.url ?? '/', 'http://mac').searchParams, folder = join(data, 'results'), rounds: unknown[] = [];
      for (const name of (await readdir(folder)).filter((f) => f.endsWith('-aim-practice.json')).sort()) {
        const round = JSON.parse(await readFile(join(folder, name), 'utf8')) as { device: number; leftHanded: boolean; lessons: unknown };
        if (String(round.device) === query.get('device') && String(round.leftHanded) === query.get('left')) rounds.push(round.lessons);
      }
      return void respond(response, 200, JSON.stringify(rounds.slice(-AIM_ROUNDS)), TYPES['.json']);
    }
    if (path === '/api/results' && request.method === 'POST') {
      if (!sameSite(request)) return void respond(response, 403);
      let text = '';
      for await (const chunk of request) if ((text += chunk).length > 5e6) return void respond(response, 413);
      const result = JSON.parse(text) as { check?: string };
      const name = `${stamp()}-${String(result.check ?? 'check').replace(/[^a-z]+/gi, '-').toLowerCase()}.json`;
      await writeFile(join(data, 'results', name), JSON.stringify(result, null, 2) + '\n');
      return void respond(response, 200, JSON.stringify({ file: `results/${name}` }), TYPES['.json']);
    }
    const file = normalize(join(pages, path === '/' ? 'index.html' : path));
    if (!file.startsWith(pages + sep)) return void respond(response, 404);
    try { respond(response, 200, await readFile(file), TYPES[extname(file)] ?? 'application/octet-stream'); }
    catch { respond(response, 404, 'Not found'); }
  }
  const sameSite = (request: IncomingMessage) => {
    const origin = request.headers.origin;
    return !origin || /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin);
  };

  const http = createServer((request, response) => {
    handle(request, response).catch(() => { if (!response.headersSent) respond(response, 400); });
  });
  const listeningWeb = await new Promise<number>((done, fail) => {
    let port = webPort;
    http.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE' && webPort !== 0 && port < webPort + PORTS_TO_TRY) http.listen(++port);
      else fail(error);
    });
    http.on('listening', () => done((http.address() as { port: number }).port));
    http.listen(port);
  });

  const appLink = `http://${address}:${listeningWeb}/app`;
  const player = async (n: Player) => {
    const link = pairingLink(address, listeningUdp, saved.key, n);
    return { link, typed: `${address}:${listeningUdp} ${saved.key} ${n}`, code: await code(link) };
  };
  const info: Info = {
    address, udpPort: listeningUdp, webPort: listeningWeb, appLink, appCode: await code(appLink),
    hasApp: await stat(appFile).then(() => true, () => false), players: { 1: await player(1), 2: await player(2) },
  };

  const sockets = new WebSocketServer({ server: http, path: '/link', perMessageDeflate: false, verifyClient: ({ req }: { req: IncomingMessage }) => isThisMac(req) && sameSite(req) });
  sockets.on('error', () => {});
  const tell = (message: ToPage, to?: WebSocket) => {
    const text = JSON.stringify(message);
    for (const page of to ? [to] : sockets.clients) if (page.readyState === WebSocket.OPEN) page.send(text);
  };
  hub.on('start', (event) => tell({ type: 'start', ...event }));
  hub.on('cancel', (event) => tell({ type: 'cancel', ...event }));
  hub.on('other way', (event) => tell({ type: 'other way', ...event }));
  hub.on('knock', (event) => tell({ type: 'knock', ...event }));
  hub.on('hit', (event) => {
    const power = powerOf(event.speed, hub.ranges);
    tell({ type: 'hit', ...event, power });
    // Saved here, on this program's own clock, whatever the page does. The page only adds its verdict.
    setTimeout(() => {
      const { player, swing, at, speed, heardAt } = event, judged = results.get(swing);
      results.delete(swing);
      record({ verdict: 'no page', error: null, during: 'no page', ...hub.settingsOf(player), ...judged, player, swing, at, speed, power, heardAfter: Math.round(heardAt - at) });
    }, FOLLOW_THROUGH);
  });
  const results = new Map<number, SwingResult>();

  /** Keeps the raw motion around a swing or a missed ball, to tune the detector and study aiming. */
  const record = (result: SwingResult) => {
    const phone = hub.status().find((p) => p.player === result.player);
    const motion = hub.motion(result.player, result.at - 1200, result.at + 500);
    if (!phone || !motion.length) {
      console.error(`Could not record player ${result.player}'s ${result.verdict}: no motion was kept for ${Math.round(performance.now() - result.at)} ms ago.`);
      return;
    }
    // A ball nobody swung at has nothing to teach.
    if (result.verdict === 'miss' && !motion.some((r) => Math.hypot(r.gx, r.gz) > LEAST_MOVEMENT)) return;
    const line = {
      date: new Date().toISOString(), pretend: phone.info.pretend === true, model: phone.info.model, device: phone.device,
      gyroscopeRange: phone.info.gyroscopeRange, ...result,
      columns: ['t', 'gx', 'gy', 'gz', 'ax', 'ay', 'az'], motion: motion.map((r) => [r.t, r.gx, r.gy, r.gz, r.ax, r.ay, r.az].map((v) => Number(v.toFixed(4)))),
    };
    appendFile(recording, JSON.stringify(line) + '\n').catch((error: Error) => console.error('Could not save the recording:', error.message));
  };

  // How the connection did during ordinary play, so no separate test is needed.
  const playing = new Map<Player, { since: number; where: string; missing: number }>();
  const startPlaying = (player: Player, where: string) => {
    hub.resetGaps();
    playing.set(player, { since: performance.now(), where, missing: hub.status().find((p) => p.player === player)?.missing ?? 0 });
  };
  const stopPlaying = (player: Player) => {
    const session = playing.get(player), phone = hub.status().find((p) => p.player === player);
    playing.delete(player);
    if (!session || !phone) return;
    const seconds = Math.round((performance.now() - session.since) / 1000);
    if (seconds < SHORTEST_SESSION) return;
    const line = {
      date: new Date().toISOString(), where: session.where, model: phone.info.model, pretend: phone.info.pretend === true, seconds,
      longestGap: Math.round(phone.longestGap), gapsOver100: phone.longGaps,
      gaps: hub.gaps(player).map(({ at, length }) => `${Math.round(length)} ms at ${((at - session.since) / 1000).toFixed(1)} s`), lostReadings: phone.missing - session.missing, roundTrip: phone.roundTrip && Math.round(phone.roundTrip * 10) / 10,
    };
    appendFile(join(data, 'results', 'connection.jsonl'), JSON.stringify(line) + '\n').catch((error: Error) => console.error('Could not save the connection log:', error.message));
  };

  sockets.on('connection', (page, request) => {
    page.on('error', () => {});
    // A page left open while the game was updated would misbehave quietly. Newer ones refresh themselves when told.
    const theirs = new URL(request.url ?? '/', 'http://mac').searchParams.get('page');
    if (request.headers.origin && theirs !== pageVersion) {
      console.error(`Turned away an out-of-date page (${theirs ?? 'from before versions were checked'}). Refresh it in the browser.`);
      tell({ type: 'refresh' }, page);
      page.close();
      return;
    }
    page.on('close', () => { for (const player of PLAYERS) stopPlaying(player); });
    page.on('message', (bytes) => {
      const arrived = performance.now();
      const message = JSON.parse(String(bytes)) as ToServer;
      switch (message.type) {
        case 'clock': return tell({ type: 'clock', id: message.id, time: arrived }, page);
        case 'settings': return hub.set(message.player, message.side, message.leftHanded);
        case 'buzz': return hub.buzz(message.player, message.milliseconds, message.strength);
        case 'result': {
          const { result } = message;
          if (result.swing) results.set(result.swing, result);
          else setTimeout(() => record(result), FOLLOW_THROUGH);
          return;
        }
        case 'playing': return message.on ? startPlaying(message.player, message.where) : stopPlaying(message.player);
        case 'point':
          appendFile(join(data, 'results', 'points.jsonl'), JSON.stringify({ date: new Date().toISOString(), pretend: hub.status().some((p) => p.info.pretend), ...message.point }) + '\n')
            .catch((error: Error) => console.error('Could not save the point:', error.message));
          return;
        case 'reset gaps': return hub.resetGaps();
        case 'correct': {
          const correction = { milliseconds: message.milliseconds, speed: message.speed };
          hub.correct(message.device, correction);
          saved.corrections[message.device] = correction;
          save().catch((error: Error) => console.error('Could not save the correction:', error.message));
        }
      }
    });
  });
  const statusTimer = setInterval(() => tell({ type: 'phones', phones: hub.status() }), 250);
  const liveTimer = setInterval(() => {
    for (const n of PLAYERS) { const reading = hub.latest(n); if (reading) tell({ type: 'live', player: n, reading }); }
  }, 33);

  return {
    hub, info, key: saved.key, url: `http://localhost:${listeningWeb}/`,
    async close() {
      clearInterval(statusTimer);
      clearInterval(liveTimer);
      for (const page of sockets.clients) page.terminate();
      sockets.close();
      http.closeAllConnections();
      await new Promise<void>((done) => http.close(() => done()));
      await hub.close();
    },
  };
}
