// Renders the home-screen icons (public/icons/*.png) from one SVG with the
// local Chrome through Playwright. Run once after changing the design:
//   node scripts/make-icons.mjs

import { chromium } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const out = path.join(root, 'public', 'icons');

// A low sun over the sea and one gull: the same motif as the favicon.
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#1C2B45"/>
      <stop offset="0.62" stop-color="#7a3b5e"/>
      <stop offset="1" stop-color="#ff8a3d"/>
    </linearGradient>
    <linearGradient id="sun" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff3c4"/>
      <stop offset="0.5" stop-color="#ffc04a"/>
      <stop offset="1" stop-color="#ff6a3d"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" fill="url(#sky)"/>
  <circle cx="256" cy="300" r="128" fill="url(#sun)"/>
  <rect y="318" width="512" height="194" fill="#3d8f96"/>
  <path d="M0 330 C64 300 128 360 192 330 C256 300 320 360 384 330 C448 300 480 340 512 326 L512 512 L0 512 Z" fill="#5fb8a5"/>
  <path d="M0 392 C80 370 150 410 256 388 C362 366 432 410 512 390" stroke="#f6e7c8" stroke-width="10" fill="none" stroke-linecap="round" opacity="0.7"/>
  <g transform="translate(150 120) scale(1.8)">
    <path d="M6 34 C22 14, 40 12, 58 32 C70 14, 92 8, 114 22" fill="none" stroke="#1C2B45" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M6 34 C22 14, 40 12, 58 32 C70 14, 92 8, 114 22" fill="none" stroke="#F6E7C8" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="58" cy="33" r="6" fill="#F2932E" stroke="#1C2B45" stroke-width="3"/>
  </g>
</svg>`;

const sizes = [
  ['apple-touch-icon.png', 180],
  ['icon-192.png', 192],
  ['icon-512.png', 512],
];

const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' });
const page = await browser.newPage();
for (const [name, size] of sizes) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
  await page.screenshot({ path: path.join(out, name), omitBackground: false, clip: { x: 0, y: 0, width: size, height: size } });
  console.log('wrote', name);
}
await browser.close();
