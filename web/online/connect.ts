import type { Call, Calls } from '../../shared/meet.ts';
import type { Player } from '../../shared/messages.ts';

/** These only tell each side its own address on the internet. */
const SERVERS: RTCConfiguration = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] };
/** Waiting longer for more ways to connect rarely finds a better one. */
const GATHER = 1500;

export const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
/** Letters and numbers nobody can guess. */
export const secret = (length: number, letters = 'abcdefghijklmnopqrstuvwxyz0123456789') =>
  Array.from(crypto.getRandomValues(new Uint32Array(length)), (n) => letters[n % letters.length]).join('');

async function gathered(peer: RTCPeerConnection): Promise<string> {
  if (peer.iceGatheringState !== 'complete') {
    await Promise.race([wait(GATHER), new Promise<void>((done) => peer.addEventListener('icegatheringstatechange', () => { if (peer.iceGatheringState === 'complete') done(); }))]);
  }
  return peer.localDescription!.sdp;
}
const opened = (channel: RTCDataChannel, longest: number) => Promise.race([
  channel.readyState === 'open' ? Promise.resolve(true) : new Promise<boolean>((done) => channel.addEventListener('open', () => done(true), { once: true })), wait(longest).then(() => false)]);
async function put(room: string, player: Player, kind: 'call' | 'answer', call: Call): Promise<void> {
  const response = await fetch(`/api/meet/${room}/${player}/${kind}`, { method: 'PUT', body: JSON.stringify(call) });
  if (!response.ok) throw new Error(`The meeting point said ${response.status}`);
}

/** The phone's side: calls the computer and waits for it to answer. Null if it didn't, or they couldn't reach each other. */
export async function callComputer(room: string, player: Player): Promise<{ peer: RTCPeerConnection; channel: RTCDataChannel } | 'no answer' | 'no way through'> {
  const peer = new RTCPeerConnection(SERVERS);
  // Like UDP: late motion is useless, so nothing is ever sent again or held back.
  const channel = peer.createDataChannel('racket', { ordered: false, maxRetransmits: 0 });
  channel.binaryType = 'arraybuffer';
  try {
    await peer.setLocalDescription(await peer.createOffer());
    const id = secret(16);
    await put(room, player, 'call', { id, sdp: await gathered(peer) });
    for (const end = performance.now() + 15_000; performance.now() < end;) {
      await wait(700);
      const response = await fetch(`/api/meet/${room}/${player}/answer?id=${id}`);
      if (response.status !== 200) continue;
      await peer.setRemoteDescription({ type: 'answer', sdp: ((await response.json()) as Call).sdp });
      if (await opened(channel, 9000)) return { peer, channel };
      peer.close();
      return 'no way through';
    }
  } catch (error) { peer.close(); throw error; }
  peer.close();
  return 'no answer';
}

/** The computer's side: who is calling. */
export async function callsTo(room: string): Promise<Calls> {
  const response = await fetch(`/api/meet/${room}`);
  return response.ok ? ((await response.json()) as Calls) : {};
}
export async function answer(room: string, player: Player, call: Call): Promise<{ peer: RTCPeerConnection; channel: RTCDataChannel } | null> {
  const peer = new RTCPeerConnection(SERVERS), arrived = new Promise<RTCDataChannel>((done) => { peer.ondatachannel = ({ channel }) => done(channel); });
  await peer.setRemoteDescription({ type: 'offer', sdp: call.sdp });
  await peer.setLocalDescription(await peer.createAnswer());
  await put(room, player, 'answer', { id: call.id, sdp: await gathered(peer) });
  const channel = await Promise.race([arrived, wait(12_000).then(() => null)]);
  if (!channel) { peer.close(); return null; }
  channel.binaryType = 'arraybuffer';
  return { peer, channel };
}
