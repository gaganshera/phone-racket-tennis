import { spawn, spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { startServer } from './server.ts';

const { values } = parseArgs({
  options: {
    'web-port': { type: 'string', default: '8000' }, 'udp-port': { type: 'string', default: '8001' },
    data: { type: 'string' }, address: { type: 'string' }, 'no-open': { type: 'boolean', default: false },
  },
});
/** The Mac's Wi-Fi leaves the home channel for this link. Measured here: gaps of 94 ms with it on, 9 ms with it off. */
const airdropLinkOn = () => process.platform === 'darwin' && /status: active/.test(spawnSync('ifconfig', ['awdl0'], { encoding: 'utf8' }).stdout ?? '');

const root = resolve(import.meta.dirname, '..');
try {
  const running = await startServer({
    root, data: values.data ? resolve(values.data) : root, webPort: Number(values['web-port']), udpPort: Number(values['udp-port']), address: values.address,
  });
  if (running.info.webPort !== Number(values['web-port'])) console.log(`Port ${values['web-port']} is busy, so the page is on ${running.info.webPort}.`);
  console.log(`Tennis is ready: ${running.url}\nPhones connect to ${running.info.address}, UDP port ${running.info.udpPort}. Press Ctrl+C to stop.`);
  if (airdropLinkOn()) console.log('\nAirDrop\'s radio link is on. It makes Wi-Fi stall about once a second, so swings can feel late.\nTo turn it off until you need it: sudo ifconfig awdl0 down');
  if (process.platform === 'darwin' && !values['no-open']) spawn('open', ['-a', 'Google Chrome', running.url], { stdio: 'ignore' }).on('error', () => {});
  const stop = () => { running.close().finally(() => process.exit(0)); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
} catch (error) {
  const busy = (error as NodeJS.ErrnoException).code === 'EADDRINUSE';
  console.error(busy ? `UDP port ${values['udp-port']} is busy. Is the game already running?` : error);
  process.exit(1);
}
