// How long the game takes to become playable, step by step, and how much it
// downloads. Prints a table; fails only if booting is absurdly slow or the
// page reports an error.

import { expect, test } from '@playwright/test';
import { watchErrors } from './helpers';

test('boot time and download size', async ({ page }) => {
  const errors = watchErrors(page);
  let bytes = 0;
  const files: { url: string; size: number }[] = [];
  page.on('response', async (r) => {
    try {
      const len = Number(r.headers()['content-length'] ?? (await r.body()).length);
      bytes += len;
      files.push({ url: r.url().replace(/^.*\//, ''), size: len });
    } catch {
      /* ignore */
    }
  });
  const t0 = Date.now();
  await page.goto('./?debug=1');
  await expect(page.getByTestId('play')).toBeVisible({ timeout: 120_000 });
  const wall = Date.now() - t0;
  const log = (await page.evaluate(() => (window as any).__bootLog)) as { step: string; t: number }[];
  const rows = log.map((e, i) => ({ step: e.step, at: Math.round(e.t), took: i + 1 < log.length ? Math.round(log[i + 1]!.t - e.t) : 0 }));
  console.table(rows);
  files.sort((a, b) => b.size - a.size);
  console.table(files.slice(0, 6).map((f) => ({ file: f.url.slice(0, 50), kB: Math.round(f.size / 1024) })));
  console.log(`playable after ${wall} ms wall clock; downloaded ${(bytes / 1048576).toFixed(2)} MB (uncompressed)`);
  expect(wall).toBeLessThan(90_000);
  expect(errors, errors.join('\n')).toEqual([]);
});
