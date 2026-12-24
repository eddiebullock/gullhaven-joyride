// City screenshot tour: every district by day and by night, plus street level
// and driving. Run with: SHOTS=1 npx playwright test city

import { test } from '@playwright/test';
import { boot, hold, play, state, watchErrors } from './helpers';

const dir = 'screenshots/latest';
test.skip(!process.env.SHOTS, 'set SHOTS=1 to take screenshots');
test.setTimeout(600_000);

const VIEWS: [string, [number, number, number], [number, number, number]][] = [
  ['overview', [40, 230, 470], [0, 0, 40]],
  ['front', [70, 26, 300], [-10, 6, 190]],
  ['pier', [100, 18, 250], [50, 14, 285]],
  ['market', [70, 34, 30], [20, 4, 95]],
  ['market-street', [22, 4.2, 146], [18, 4.5, 60]],
  ['steps', [30, 34, 50], [10, 18, -120]],
  ['docks', [140, 40, -60], [235, 6, 40]],
  ['lighthouse', [-205, 26, 175], [-255, 20, 240]],
  ['headland', [-140, 30, -40], [-230, 10, 90]],
];

test('city tour', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await page.evaluate((q) => (window as any).__game.setQuality(q), process.env.QUALITY ?? 'high');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${dir}/title.png` });
  await play(page);
  await page.evaluate(() => (window as any).__game.pauseTime(true));
  await page.waitForTimeout(1000);
  await page.screenshot({ path: `${dir}/spawn.png` });

  for (const [label, t] of [
    ['day', 0.72],
    ['night', 0.93],
  ] as const) {
    await page.evaluate((tt) => (window as any).__game.setTime(tt), t);
    const only = (process.env.ONLY ?? '').split(',').filter(Boolean);
    for (const [name, pos, look] of VIEWS) {
      if (only.length && !only.includes(name)) continue;
      await page.evaluate(([p, l]) => (window as any).__game.camera(p, l), [pos, look]);
      await page.waitForTimeout(700);
      await page.screenshot({ path: `${dir}/${name}-${label}.png` });
    }
  }
  await page.evaluate(() => (window as any).__game.camera(null));
  await page.evaluate(() => (window as any).__game.setTime(0.68));
  // borrow the Swift Nine and drive along the Front
  await page.evaluate(() => {
    const g = (window as any).__game;
    const v = g.game.vehicles[0];
    g.teleport(v.phys.pos.x - 3, v.phys.pos.z - 2);
  });
  await page.waitForTimeout(500);
  await page.keyboard.press('KeyF');
  await page.waitForTimeout(1200);
  await hold(page, 'KeyW', 3000);
  await page.screenshot({ path: `${dir}/driving.png` });
  await page.keyboard.press('F3');
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${dir}/driving-debug.png` });
  console.log('state', JSON.stringify(await state(page)));
  console.log('errors:', errors);
});
