import '@fontsource-variable/saira';
import { MotionReader } from '../../shared/browser-motion.ts';
import { decode, encode, Kind, type Message, type PhoneInfo, type Player, type Reading } from '../../shared/messages.ts';
import { find, NAMES } from '../dom.ts';
import { callComputer, wait } from './connect.ts';

/** Each message repeats this many readings, so losing one or two costs nothing. */
const REPEATED = 12;
/** The fastest turn counted as full power. Browsers don't say what a phone can measure; most stop at 1000 or 2000. */
const RANGE = (1000 * Math.PI) / 180;
const APPLE = /iPhone|iPad|iPod/.test(navigator.userAgent);

const title = find('#title'), detail = find('#detail'), go = find<HTMLButtonElement>('#go');
const [, room, key, who] = /^#([a-z0-9]{16})\.([0-9a-f]{16})\.([12])$/.exec(location.hash) ?? [];
const player = Number(who) as Player;
const device = Number(localStorage.getItem('device')) || 1 + (crypto.getRandomValues(new Uint32Array(1))[0] % 0x7ffffffe);
localStorage.setItem('device', String(device));
const run = crypto.getRandomValues(new Uint16Array(1))[0];

const say = (heading: string, more: string) => { title.textContent = heading; detail.textContent = more; };

const reader = new MotionReader(APPLE);
let channel: RTCDataChannel | null = null, recent: Reading[] = [], count = -1, lastMotion = 0, lastHeard = 0;
const buzzed: number[] = [];

function send(message: { kind: Kind } & Record<string, unknown>): void {
  if (channel?.readyState === 'open') channel.send(encode({ key, player, device, run, ...message } as unknown as Message) as Uint8Array<ArrayBuffer>);
}
function receive(bytes: Uint8Array): void {
  const now = performance.now(), message = decode(bytes);
  if (!message || message.key !== key || message.run !== run) return;
  lastHeard = now;
  if (message.kind === Kind.clockQuestion) send({ kind: Kind.clockAnswer, id: message.id, time: now });
  else if (message.kind === Kind.welcome && message.accepted) {
    document.body.classList.add('on');
    if (title.textContent !== `${NAMES[player]}: ready`) say(`${NAMES[player]}: ready`, 'Look at the computer and play.\nHold tight, and keep this page open.');
  } else if (message.kind === Kind.buzz && !buzzed.includes(message.id)) {
    buzzed.push(message.id);
    if (buzzed.length > 20) buzzed.shift();
    navigator.vibrate?.(message.milliseconds);
  }
}

function move(event: DeviceMotionEvent): void {
  const { rotationRate: r, accelerationIncludingGravity: g } = event;
  if (r?.alpha == null || r.beta == null || r.gamma == null || g?.x == null || g.y == null || g.z == null) return;
  const now = performance.now(), t = Math.abs(event.timeStamp - now) < 500 ? event.timeStamp : now;
  lastMotion = now;
  const readings = reader.push({ t, rotation: { alpha: r.alpha, beta: r.beta, gamma: r.gamma }, gravity: { x: g.x, y: g.y, z: g.z } });
  if (!readings.length) return;
  count += readings.length;
  recent = [...recent, ...readings].slice(-REPEATED);
  send({ kind: Kind.motion, sequence: count, readings: recent });
}

async function describe(): Promise<PhoneInfo> {
  const agent = (navigator as { userAgentData?: { getHighEntropyValues(names: string[]): Promise<{ model?: string }> } }).userAgentData;
  const { model } = await agent?.getHighEntropyValues(['model']).catch(() => ({ model: '' })) ?? { model: '' };
  return { model: model || (APPLE ? 'iPhone' : 'Phone'), android: '', battery: -1, gyroscope: 'in a browser', accelerometer: 'in a browser', gyroscopeRange: RANGE, accelerometerRange: 78, claim: true };
}

/** The screen must stay on, since a dark phone stops reporting how it moves. */
async function stayAwake(): Promise<void> {
  const ask = () => { if (!document.hidden) void navigator.wakeLock?.request('screen').catch(() => {}); };
  ask();
  document.addEventListener('visibilitychange', ask);
}

async function start(): Promise<void> {
  const motion = window.DeviceMotionEvent as (typeof DeviceMotionEvent & { requestPermission?(): Promise<string> }) | undefined;
  if (!motion) return say('This phone can\'t be a racket', 'Its browser doesn\'t share how it moves. Try Chrome or Safari.');
  // Only iPhones ask, and only while handling a tap.
  if (motion.requestPermission && (await motion.requestPermission().catch(() => 'denied')) !== 'granted') {
    return say('Motion is switched off', 'The game needs to feel your swing. Close this page, scan the code again and tap Allow.');
  }
  go.hidden = true;
  void document.documentElement.requestFullscreen?.().catch(() => {});
  void stayAwake();
  addEventListener('devicemotion', move);
  say(`${NAMES[player]}: connecting…`, 'Keep the game open on the computer.');
  await wait(800);
  if (!lastMotion) return say('No motion from this phone', 'It may have no gyroscope, or its browser blocks motion sensors. Check the site settings, or try another browser.');
  const info = await describe();
  setInterval(() => send({ kind: Kind.hello, info }), 500);
  for (;;) {
    let line: Awaited<ReturnType<typeof callComputer>>;
    try { line = await callComputer(room, player); } catch { say('No internet?', 'Trying again…'); await wait(2500); continue; }
    if (line === 'no answer') { say(`${NAMES[player]}: looking for the game…`, 'Is it still open on the computer, with its window showing?\nIf it was closed, scan the new code.'); continue; }
    if (line === 'no way through') { say('Can\'t reach the computer', 'Put the phone and the computer on the same Wi-Fi. Some office and guest networks block this.\nTrying again…'); await wait(1500); continue; }
    const { peer } = line;
    channel = line.channel;
    lastHeard = performance.now();
    channel.onmessage = ({ data }) => receive(new Uint8Array(data as ArrayBuffer));
    send({ kind: Kind.hello, info });
    // The computer asks for the time ten times a second, so silence means it is gone.
    while (channel.readyState === 'open' && (document.hidden || performance.now() - lastHeard < 4000)) await wait(300);
    channel = null;
    peer.close();
    document.body.classList.remove('on');
    say(`${NAMES[player]}: reconnecting…`, 'Keep the game open on the computer.');
  }
}

if (!room) say('Open the game on a computer', `Go to ${location.host} on a computer, then scan the code it shows with this phone.`);
else {
  document.body.dataset.player = who;
  say(`You are ${NAMES[player]}`, 'Hold the phone like a racket handle, upright, with a firm grip or a wrist strap.');
  go.hidden = false;
  go.onclick = () => { go.hidden = true; void start(); };
}
