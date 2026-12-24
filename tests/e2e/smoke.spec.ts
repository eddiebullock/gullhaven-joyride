// Load, press Play, walk, enter a car, drive, exit. Fails on any console error.

import { expect, test } from '@playwright/test';
import { boot, holdSim, play, state, watchErrors } from './helpers';

test('smoke: play, walk, drive, exit', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await page.evaluate(() => (window as any).__game.setQuality('low'));
  await play(page);

  const s0 = await state(page);
  expect(s0.hero.state).toBe('foot');

  // Walk forward
  await holdSim(page, 'KeyW', 1.2);
  const s1 = await state(page);
  const walked = Math.hypot(s1.hero.x - s0.hero.x, s1.hero.z - s0.hero.z);
  expect(walked).toBeGreaterThan(2);

  // Get into the nearest vehicle (teleport next to one first)
  await page.evaluate(() => {
    const g = (window as any).__game;
    const v = g.game.vehicles[0];
    g.teleport(v.phys.pos.x + 3, v.phys.pos.z);
  });
  await page.waitForTimeout(300);
  await page.keyboard.press('KeyF');
  await page.waitForFunction(() => (window as any).__game.state().hero.state === 'driving', null, { timeout: 20000 });

  // Drive
  await holdSim(page, 'KeyW', 2.5);
  const s2 = await state(page);
  expect(s2.vehicle).not.toBeNull();
  expect(s2.vehicle.speed).toBeGreaterThan(5);

  // Exit (moving: she dives out) then stand up
  await page.keyboard.press('KeyF');
  await page.waitForFunction(() => (window as any).__game.state().hero.state !== 'driving', null, { timeout: 20000 });
  await page.waitForFunction(() => (window as any).__game.state().hero.state === 'foot', null, { timeout: 30000 });
  const s3 = await state(page);
  expect(s3.nan).toBe(false);

  expect(errors, errors.join('\n')).toEqual([]);
});
