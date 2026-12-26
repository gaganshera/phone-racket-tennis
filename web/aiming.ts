import { readAim, selfCheck, teach, type Lesson } from '../shared/aim.ts';
import type { Hit } from '../shared/link.ts';
import type { Player } from '../shared/messages.ts';
import type { Side } from '../shared/swing.ts';
import type { Link } from './link.ts';
import { settings, type AimMemory } from './settings.ts';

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
/** Reads where this swing was aimed, or nothing if this player aims by timing. */
export function aimOfHit(link: Link, { player, device, shape }: Hit): ((side: Side, error: number) => number | null) | undefined {
  if (!settings.aimBySwing() || !shape) return undefined;
  const key = `${device} ${settings.leftHanded(player)}`, memory = inUse.get(key) ?? memoryOf(link, player);
  if (!memory) return undefined;
  inUse.set(key, memory);
  return (side, error) => readAim(memory.taught[side], shape, error);
}

/** The switch between the two ways of aiming, and what to know about it. */
export const AIMS = { timing: 'By timing', swing: 'By swing' } as const;
export function aimNote(link: Link, players: readonly Player[]): string {
  if (!settings.aimBySwing()) return '';
  return players.some((p) => link.phone(p) && !memoryOf(link, p)) ? 'Aiming by swing needs aim practice first, with this phone and hand. Until then, timing decides.' : '';
}
