// Prints the cover to PDF and to a 300 dpi JPEG: node docs/cover/render.mjs
// Uses Playwright's browser (the installed Chrome locally, as the tests do).

import { chromium } from '@playwright/test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const url = pathToFileURL(join(here, 'cover.html')).href;
const MM = 96 / 25.4; // CSS pixels per millimetre
const DPI300 = 300 / 96; // device pixels per CSS pixel at 300 dpi

const jobs = [
  { hash: '', name: 'smal-joyride-cover-a4', w: 210, h: 297 },
  { hash: '#insert', name: 'smal-joyride-dvd-insert', w: 297, h: 210 },
];

const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' });
for (const job of jobs) {
  const width = Math.round(job.w * MM);
  const height = Math.round(job.h * MM);
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: DPI300 });
  await page.goto(`${url}?print${job.hash}`);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((i) => i.decode().catch(() => undefined)));
  });
  const missing = await page.evaluate(() => [...document.images].filter((i) => !i.naturalWidth).map((i) => i.getAttribute('src')));
  if (missing.length) console.warn('missing pictures:', [...new Set(missing)].join(', '));
  await page.pdf({ path: join(here, `${job.name}.pdf`), width: `${job.w}mm`, height: `${job.h}mm`, printBackground: true, preferCSSPageSize: true });
  await page.screenshot({ path: join(here, `${job.name}.jpg`), type: 'jpeg', quality: 92, clip: { x: 0, y: 0, width, height } });
  console.log('wrote', job.name);
  await page.close();
}
await browser.close();
