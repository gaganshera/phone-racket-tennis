import type { Outfit } from './figure.ts';

export const OUTFITS = {
  red: { skin: 0xd9a27a, shirt: 0xe2452f, trim: 0xfbf4e6, shorts: 0xfbf4e6, hair: 0x3a2419, racket: 0xe2452f, head: 'band', shoes: 0xfbf4e6 },
  blue: { skin: 0xb97a50, shirt: 0x35a3e8, trim: 0xfbf4e6, shorts: 0x17324f, hair: 0x1f1613, racket: 0x35a3e8, head: 'cap', shoes: 0xfbf4e6 },
} as const satisfies Record<string, Outfit>;
