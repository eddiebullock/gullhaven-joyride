// Screenshot tour. Writes PNGs to screenshots/latest/ for manual review.
// Run with: SHOTS=1 npx playwright test shots

import { test } from '@playwright/test';
import { boot, hold, play, watchErrors } from './helpers';

const dir = 'screenshots/latest';
test.skip(!process.env.SHOTS, 'set SHOTS=1 to take screenshots');

test('m1 tour', async ({ page }) => {
  const errors = watchErrors(page);
  const level = process.env.LEVEL ?? '';
  await boot(page, level ? `level=${level}` : '');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${dir}/title.png` });
  await play(page);
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${dir}/foot.png` });
  await hold(page, 'KeyW', 800);
  await page.screenshot({ path: `${dir}/running.png` });
  await page.evaluate(() => {
    const g = (window as any).__game;
    const v = g.game.vehicles[0];
    g.teleport(v.phys.pos.x - 4, v.phys.pos.z - 2);
  });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${dir}/near-car.png` });
  await page.keyboard.press('KeyF');
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${dir}/in-car.png` });
  await hold(page, 'KeyW', 2500);
  await page.screenshot({ path: `${dir}/driving.png` });
  await page.keyboard.down('KeyW');
  await page.keyboard.down('KeyD');
  await page.keyboard.down('Space');
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${dir}/drift.png` });
  await page.keyboard.up('Space');
  await page.keyboard.up('KeyD');
  await page.keyboard.up('KeyW');
  await page.keyboard.press('F3');
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${dir}/debug.png` });
  console.log('errors:', errors);
});
