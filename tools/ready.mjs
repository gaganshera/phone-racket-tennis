// Runs before `npm run online`, so that it works straight after cloning. Plain JavaScript, since nothing is installed yet.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 12)) {
  console.error(`This needs Node 22.12 or newer, and this is ${process.versions.node}. Get it from https://nodejs.org`);
  process.exit(1);
}
const { dependencies } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
if (Object.keys(dependencies).some((name) => !existsSync(new URL(`../node_modules/${name}`, import.meta.url)))) {
  console.log('First time here, so installing what the game needs. This takes a minute.');
  const { status } = spawnSync('npm', ['install', '--no-fund', '--no-audit'], { stdio: 'inherit', shell: process.platform === 'win32', cwd: new URL('..', import.meta.url) });
  if (status) process.exit(status);
}
