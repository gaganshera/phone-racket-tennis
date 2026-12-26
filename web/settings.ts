import type { Player } from '../shared/messages.ts';

/** Choices kept in this browser and shared by every page. */
export const settings = {
  leftHanded: (player: Player): boolean => localStorage.getItem(`left-handed-${player}`) === 'yes',
  setLeftHanded: (player: Player, left: boolean): void => localStorage.setItem(`left-handed-${player}`, left ? 'yes' : 'no'),
  screenDelay: (): number => Number(localStorage.getItem('screen-delay')) || 0,
  setScreenDelay: (ms: number): void => localStorage.setItem('screen-delay', String(ms)),
  music: (): boolean => localStorage.getItem('music') !== 'off',
  setMusic: (on: boolean): void => localStorage.setItem('music', on ? 'on' : 'off'),
  umpire: (): boolean => localStorage.getItem('umpire') !== 'off',
  setUmpire: (on: boolean): void => localStorage.setItem('umpire', on ? 'on' : 'off'),
  /** What was last chosen on the Match page. */
  matchChoice: (name: string, otherwise: string): string => localStorage.getItem(`match-${name}`) ?? otherwise,
  setMatchChoice: (name: string, value: string): void => localStorage.setItem(`match-${name}`, value),
  bestRally: (): number => Number(localStorage.getItem('best-rally')) || 0,
  setBestRally: (hits: number): void => localStorage.setItem('best-rally', String(hits)),
};
