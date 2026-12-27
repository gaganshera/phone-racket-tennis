import QRCode from 'qrcode';
import type { Player } from '../../shared/messages.ts';
import type { PairInfo } from '../pair.ts';
import { OnlineLink } from './link.ts';

export async function goOnline(): Promise<{ link: OnlineLink; pairing: PairInfo }> {
  const link = new OnlineLink();
  const code = async (player: Player) => ({ code: await QRCode.toString(link.racket(player), { type: 'svg', margin: 2, errorCorrectionLevel: 'M' }), typed: link.racket(player) });
  return { link, pairing: { players: { 1: await code(1), 2: await code(2) }, how: 'Scan this with the phone\'s camera, open the link and tap Start. Nothing to install.' } };
}

/** The game needs a big screen, with the phone in the player's hand. Says so on a phone, and stops there. */
export const isPhone = (): boolean => matchMedia('(hover: none) and (pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;
