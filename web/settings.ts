import type { Player } from '../shared/messages.ts';

/** Choices kept in this browser and shared by every page. */
export const settings = {
  leftHanded: (player: Player): boolean => localStorage.getItem(`left-handed-${player}`) === 'yes',
  setLeftHanded: (player: Player, left: boolean): void => localStorage.setItem(`left-handed-${player}`, left ? 'yes' : 'no'),
  screenDelay: (): number => Number(localStorage.getItem('screen-delay')) || 0,
  setScreenDelay: (ms: number): void => localStorage.setItem('screen-delay', String(ms)),
  bestRally: (): number => Number(localStorage.getItem('best-rally')) || 0,
  setBestRally: (hits: number): void => localStorage.setItem('best-rally', String(hits)),
};
