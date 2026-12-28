import { spawn } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { generate } from 'selfsigned';
import { meet, type MeetStore } from '../shared/meet.ts';
import { homeAddress, TYPES } from './server.ts';

/*
 * Plays the online version from this computer, with a phone's browser as the racket and nothing on the internet. This
 * computer opens the game at localhost. Phones share their motion only with secure pages, so they get https.
 */
const { values } = parseArgs({ options: { port: { type: 'string', default: '8400' }, 'phone-port': { type: 'string', default: '8443' }, address: { type: 'string' }, 'no-open': { type: 'boolean', default: false } } });
const root = resolve(import.meta.dirname, '..'), pages = join(root, 'dist-online'), address = values.address ?? homeAddress();
const PORTS_TO_TRY = 20, LONGEST_MESSAGE = 30_000;

/** Kept, so that a phone which accepted it isn't asked again. Made anew when this computer's address changes. */
async function certificate(): Promise<{ key: string; cert: string }> {
  const file = join(root, '.certificate.json');
  try {
    const saved = JSON.parse(await readFile(file, 'utf8')) as { key: string; cert: string }, { validTo, subjectAltName } = new X509Certificate(saved.cert);
    if (Date.parse(validTo) > Date.now() + 86_400_000 && subjectAltName?.split(', ').includes(`IP Address:${address}`)) return saved;
  } catch { /* First run. */ }
  const made = await generate([{ name: 'commonName', value: 'Phantom Open on this computer' }], {
    algorithm: 'sha256',
    extensions: [{ name: 'basicConstraints', cA: false }, { name: 'extKeyUsage', serverAuth: true }, { name: 'subjectAltName', altNames: [{ type: 7, ip: address }, { type: 2, value: 'localhost' }] }],
  });
  const saved = { key: made.private, cert: made.cert };
  await writeFile(file, JSON.stringify(saved), { mode: 0o600 });
  return saved;
}

const kept = new Map<string, string>();
const store: MeetStore = { get: async (key) => kept.get(key) ?? null, set: async (key, value) => { kept.set(key, value); }, delete: async (key) => { kept.delete(key); } };
let phones = '';

async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const url = new URL(request.url ?? '/', 'http://here');
  if (url.pathname.startsWith('/api/')) {
    let body = '';
    for await (const chunk of request) { body += chunk; if (body.length > LONGEST_MESSAGE) return void response.writeHead(413).end(); }
    const answer = await meet(new Request(url, { method: request.method, ...(body ? { body } : {}) }), store);
    return void response.writeHead(answer.status, Object.fromEntries(answer.headers)).end(await answer.text());
  }
  // URL has already taken out any "..", so this stays inside the pages.
  const path = url.pathname === '/' ? '/index.html' : url.pathname, found = await readFile(join(pages, path)).catch(() => null);
  if (!found) return void response.writeHead(404).end();
  const page = path === '/index.html' ? found.toString().replace('<head>', `<head><meta name="phones" content="${phones}">`) : found;
  response.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'text/plain', 'cache-control': 'no-store' }).end(page);
}
const answer = (request: IncomingMessage, response: ServerResponse) => {
  handle(request, response).catch(() => { if (!response.headersSent) response.writeHead(400); response.end(); });
};
/** Moves to the next free port if this one is busy. */
const listen = (server: Server, first: number, host?: string) => new Promise<number>((done, fail) => {
  let port = first;
  server.on('error', (error: NodeJS.ErrnoException) => { if (error.code === 'EADDRINUSE' && port < first + PORTS_TO_TRY) server.listen(++port, host); else fail(error); });
  server.on('listening', () => done((server.address() as AddressInfo).port));
  server.listen(port, host);
});

phones = `https://${address}:${await listen(createSecureServer(await certificate(), answer), Number(values['phone-port']))}/`;
const game = `http://localhost:${await listen(createServer(answer), Number(values.port), 'localhost')}/`;
console.log(`
Phantom Open is ready: ${game}

1. Put the phone on the same Wi-Fi as this computer.
2. In the game, choose "Connect your phone" and scan the code with the phone's camera.
3. The phone says the connection isn't private, since this computer made its own certificate. Tap Advanced, then Proceed.
4. Tap Start on the phone, and play.

Press Ctrl+C to stop.`);
if (address === '127.0.0.1') console.log('\nThis computer isn\'t on a home network, so a phone can\'t reach it yet. Join the Wi-Fi and start again.');
if (!values['no-open']) {
  const [command, ...more] = { darwin: ['open'], win32: ['cmd', '/c', 'start', ''] }[process.platform as string] ?? ['xdg-open'];
  spawn(command, [...more, game], { stdio: 'ignore' }).on('error', () => {});
}
