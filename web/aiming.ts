import { FAIR, readAim, selfCheck, shareRight, teach, type Lesson } from '../shared/aim.ts';
import type { Hit } from '../shared/link.ts';
import type { Player } from '../shared/messages.ts';
import type { Side } from '../shared/swing.ts';
import { NAMES } from './dom.ts';
import type { Link } from './link.ts';
import { settings, type AimMemory } from './settings.ts';

/** Sent to the page when a phone's aim has been learned, since that takes a moment after it connects. */
export const AIM_LEARNED = 'aim learned';

/** What aim practice learned about the phone this player holds, in the hand they use. */
export function memoryOf(link: Link, player: Player): AimMemory | null {
  const phone = link.phone(player);
  return phone ? settings.aim(phone.device, settings.leftHanded(player)) : null;
}

const SIDES = ['forehand', 'backhand'] as const;
/** Learns afresh from every practice round done with this phone and hand. Null if there are none. */
export async function learnAim(device: number, leftHanded: boolean): Promise<AimMemory | null> {
  const rounds = (await (await fetch(`/api/aim?device=${device}&left=${leftHanded}`)).json()) as Lesson[][];
  if (!rounds.length) return null;
  const of = (side: Side) => rounds.map((round) => round.filter((l) => l.side === side));
  const memory: AimMemory = {
    taught: Object.fromEntries(SIDES.map((side) => [side, teach(...of(side))])) as AimMemory['taught'],
    proof: Object.fromEntries(SIDES.map((side) => { const count = of(side).flat().length; return [side, { right: Math.round(selfCheck(...of(side)) * count), of: count }]; })) as AimMemory['proof'],
    rounds: rounds.length,
  };
  settings.setAim(device, leftHanded, memory);
  inUse.delete(`${device} ${leftHanded}`);
  dispatchEvent(new Event(AIM_LEARNED));
  return memory;
}
/** Learns for each phone as it connects, so what it knows is always up to date. */
export function keepAimsFresh(link: Link): void {
  const done = new Set<number>();
  link.on('phones', () => {
    for (const { device, connected } of link.phones) if (connected && !done.has(device)) { done.add(device); for (const left of [false, true]) void learnAim(device, left).catch(() => done.delete(device)); }
  });
}

/** Learned aims in use. Kept between shots, since each remembers the last few headings. */
const inUse = new Map<string, AimMemory>();
/** Whether the swing decides with what was learned. If it was read badly in practice, only when the player asked for it. */
export const swingDecides = (memory: AimMemory | null): memory is AimMemory => memory !== null && settings.aimBySwing() && (settings.choseSwing() || shareRight(memory.proof) >= FAIR);
/** Reads where this swing was aimed, or nothing if this player aims by timing. */
export function aimOfHit(link: Link, { player, device, shape }: Hit): ((side: Side, error: number) => number | null) | undefined {
  if (!settings.aimBySwing() || !shape) return undefined;
  const key = `${device} ${settings.leftHanded(player)}`, memory = inUse.get(key) ?? memoryOf(link, player);
  if (!swingDecides(memory)) return undefined;
  inUse.set(key, memory);
  return (side, error) => readAim(memory.taught[side], shape, error);
}

/** The switch between the two ways of aiming, and what to know about it. */
export const AIMS = { swing: 'By swing', timing: 'By timing' } as const;
/** Who still aims by timing although the swing should decide, and why. */
export function aimNote(link: Link, players: readonly Player[]): string {
  if (!settings.aimBySwing()) return '';
  return players.filter((p) => link.phone(p) && !swingDecides(memoryOf(link, p)))
    .map((p) => ` ${NAMES[p]} aims by timing until ${memoryOf(link, p) ? 'aim practice reads those swings better' : 'you do aim practice with that phone and hand'}.`).join('');
}
