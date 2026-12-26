import { readAim } from '../shared/aim.ts';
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

/** Learned aims in use. Kept between shots, since each remembers the last few headings. */
const inUse = new Map<string, AimMemory>();
/** Reads where this swing was aimed, or nothing if this player aims by timing. */
export function aimOfHit(link: Link, { player, device, shape }: Hit): ((side: Side, error: number) => number | null) | undefined {
  if (!settings.aimBySwing() || !shape) return undefined;
  const key = `${device} ${settings.leftHanded(player)}`, stored = memoryOf(link, player), kept = inUse.get(key), memory = kept?.date === stored?.date ? kept : stored;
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
