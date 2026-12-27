import type { Player } from '../shared/messages.ts';
import { el, find, milliseconds, NAMES } from './dom.ts';
import type { Link } from './link.ts';

const DEGREES = 180 / Math.PI;
const TRACE = 90;
/** Rotation at the top of the live trace, in degrees per second. */
const TRACE_TOP = 1200;

/** What to scan for each player, how, and anything else to show below. */
export interface PairInfo { players: Record<Player, { code: string; typed: string }>; how: string; below?: Node }

/** Pairing codes, connection details and a live trace of each phone's rotation. */
export function buildPairPage(link: Link, info: PairInfo): void {
  const card = (player: Player) => {
    const code = el('div', { class: 'code', innerHTML: info.players[player].code });
    const state = el('span', { class: 'state off' }, 'Not connected'), details = el('dl');
    const trace = el('canvas', { class: 'live', width: 600, height: 140 }), values: number[] = [];
    trace.setAttribute('aria-label', `${NAMES[player]} phone's rotation, live`);
    link.on('live', ({ player: who, reading }) => {
      if (who !== player) return;
      values.push(Math.hypot(reading.gx, reading.gz) * DEGREES);
      if (values.length > TRACE) values.shift();
      const pen = trace.getContext('2d')!;
      pen.clearRect(0, 0, 600, 140);
      pen.strokeStyle = player === 1 ? '#c62828' : '#1557b0';
      pen.lineWidth = 4;
      pen.beginPath();
      values.forEach((v, i) => pen.lineTo((i / (TRACE - 1)) * 600, 136 - Math.min(1, v / TRACE_TOP) * 130));
      pen.stroke();
    });
    link.on('phones', () => {
      const phone = link.phone(player);
      state.textContent = phone?.connected ? 'Connected' : 'Not connected';
      state.className = `state ${phone?.connected ? 'on' : 'off'}`;
      details.replaceChildren(...(phone ? Object.entries({
        Phone: `${phone.info.model}${phone.info.android ? `, Android ${phone.info.android}` : ''}${phone.info.pretend ? ' (pretend)' : ''}`,
        ...(phone.info.battery >= 0 ? { Battery: `${phone.info.battery}%` } : {}),
        Readings: `${phone.readingsPerSecond} a second, ${phone.missing} never arrived`,
        'Quickest round trip': milliseconds(phone.roundTrip),
        'Largest rotation': `${Math.round(phone.info.gyroscopeRange * DEGREES)}°/s (${phone.info.gyroscope})`,
        'Largest acceleration': `${(phone.info.accelerometerRange / 9.81).toFixed(1)} g`,
        Correction: `${phone.correction.milliseconds.toFixed(1)} ms, power × ${phone.correction.speed.toFixed(3)}`,
      }).flatMap(([name, value]) => [el('dt', {}, name), el('dd', {}, value)]) : []));
    });
    return el('div', { class: 'card', 'data-player': player },
      el('h2', {}, `${NAMES[player]} `, state), el('p', {}, info.how),
      code, el('p', { class: 'typed' }, info.players[player].typed), details, trace);
  };
  find('#pair').append(el('div', { class: 'columns' }, card(1), card(2)), ...(info.below ? [info.below] : []));
}
