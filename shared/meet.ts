/**
 * Where a phone and a computer find each other when playing online. The phone leaves a call in the computer's room, the
 * computer leaves an answer, and from then on they talk directly. Nothing about the game passes through here.
 */
export interface MeetStore { get(key: string): Promise<string | null>; set(key: string, value: string): Promise<void>; delete(key: string): Promise<void> }
export interface Call { id: string; sdp: string }
export type Calls = Partial<Record<1 | 2, Call>>;

/** A call nobody answered in this long is over, in milliseconds. */
const CALL_LASTS = 60_000;
const LONGEST = 20_000;
const PATH = /^\/api\/meet\/([a-z0-9]{16})(?:\/([12])\/(call|answer))?$/;

const reply = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'cache-control': 'no-store', ...(body === undefined ? {} : { 'content-type': 'application/json' }) } });

export async function meet(request: Request, store: MeetStore, now = Date.now()): Promise<Response> {
  const url = new URL(request.url), found = PATH.exec(url.pathname);
  if (!found) return reply(404);
  const [, room, player, kind] = found;
  const read = async (key: string): Promise<(Call & { at: number }) | null> => {
    const saved = JSON.parse((await store.get(key)) ?? 'null') as (Call & { at: number }) | null;
    return saved && now - saved.at < CALL_LASTS ? saved : null;
  };
  if (!player) {
    if (request.method !== 'GET') return reply(405);
    const [one, two] = await Promise.all([1, 2].map((p) => read(`${room}/${p}/call`))), calls: Calls = {};
    if (one) calls[1] = { id: one.id, sdp: one.sdp };
    if (two) calls[2] = { id: two.id, sdp: two.sdp };
    return reply(200, calls);
  }
  const callKey = `${room}/${player}/call`, answerKey = `${room}/${player}/answer`;
  if (request.method === 'PUT') {
    const text = await request.text();
    if (text.length > LONGEST) return reply(413);
    let body: Partial<Call> | null;
    try { body = JSON.parse(text) as Partial<Call> | null; } catch { return reply(400); }
    if (!body || typeof body.id !== 'string' || !/^[a-z0-9]{8,32}$/.test(body.id) || typeof body.sdp !== 'string' || !body.sdp.startsWith('v=0')) return reply(400);
    await store.set(kind === 'call' ? callKey : answerKey, JSON.stringify({ id: body.id, sdp: body.sdp, at: now }));
    if (kind === 'answer' && (await read(callKey))?.id === body.id) await store.delete(callKey);
    return reply(204);
  }
  if (request.method === 'GET' && kind === 'answer') {
    const answer = await read(answerKey);
    if (!answer || answer.id !== url.searchParams.get('id')) return reply(204);
    await store.delete(answerKey);
    return reply(200, { id: answer.id, sdp: answer.sdp });
  }
  return reply(405);
}
