import type { Taught } from '../shared/aim.ts';
import type { Player } from '../shared/messages.ts';
import type { Side } from '../shared/swing.ts';

export interface AimMemory { taught: Record<Side, Taught>; /** Swings read the intended way while hidden from the learning, and all of them. */ proof: Record<Side, { right: number; of: number }>; rounds: number }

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
  /** How shots are aimed: by the swing once it has been learned, unless the player picks timing. */
  aimBySwing: (): boolean => localStorage.getItem('aim-by') !== 'timing',
  /** Whether the player picked aiming by swing themselves, rather than leaving it as it came. */
  choseSwing: (): boolean => localStorage.getItem('aim-by') === 'swing',
  setAimBySwing: (on: boolean): void => localStorage.setItem('aim-by', on ? 'swing' : 'timing'),
  /** What aim practice learned. A phone is held its own way, and each hand swings differently. */
  aim: (device: number, leftHanded: boolean): AimMemory | null => JSON.parse(localStorage.getItem(`aim-${device}-${leftHanded ? 'left' : 'right'}`) ?? 'null') as AimMemory | null,
  setAim: (device: number, leftHanded: boolean, memory: AimMemory): void => localStorage.setItem(`aim-${device}-${leftHanded ? 'left' : 'right'}`, JSON.stringify(memory)),
  bestRally: (): number => Number(localStorage.getItem('best-rally')) || 0,
  setBestRally: (hits: number): void => localStorage.setItem('best-rally', String(hits)),
};
