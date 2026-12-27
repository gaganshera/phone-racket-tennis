import type { Lesson } from '../shared/aim.ts';

/** The version on the internet, where phones use a web page as the racket. Decided when building, so neither carries the other. */
export const ONLINE = import.meta.env.MODE === 'online';
/** What a player has open on the phone. */
export const RACKET = ONLINE ? 'the racket page' : 'the racket app';

/** Aiming learns from this many of the latest rounds. */
const AIM_ROUNDS = 5;
const place = (device: number, leftHanded: boolean) => `aim-rounds-${device}-${leftHanded ? 'left' : 'right'}`;

/** Every practice round with this phone in this hand, oldest first. Online they are kept in this browser only. */
export async function aimRounds(device: number, leftHanded: boolean): Promise<Lesson[][]> {
  if (ONLINE) return JSON.parse(localStorage.getItem(place(device, leftHanded)) ?? '[]') as Lesson[][];
  return (await (await fetch(`/api/aim?device=${device}&left=${leftHanded}`)).json()) as Lesson[][];
}
export async function saveAimRound(round: { device: number; leftHanded: boolean; lessons: Lesson[] } & Record<string, unknown>): Promise<void> {
  if (!ONLINE) { await fetch('/api/results', { method: 'POST', body: JSON.stringify(round) }); return; }
  const rounds = [...await aimRounds(round.device, round.leftHanded), round.lessons].slice(-AIM_ROUNDS);
  localStorage.setItem(place(round.device, round.leftHanded), JSON.stringify(rounds));
}
