// Builds gullhaven-joyride.zip with index.html at its root (itch.io HTML game).
import { execSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const dist = resolve('dist');
const out = resolve('gullhaven-joyride.zip');
if (!existsSync(resolve(dist, 'index.html'))) execSync('npm run build', { stdio: 'inherit' });
if (existsSync(out)) rmSync(out);
execSync(`zip -qr -X "${out}" .`, { cwd: dist, stdio: 'inherit' });
console.log(`wrote ${out}`);
