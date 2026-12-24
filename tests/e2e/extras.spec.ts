// Golden chips, photo mode and the map: walking into a chip collects it (and
// it stays collected after a reload); P freezes the world, flies a free camera
// with no HUD, saves a PNG on Enter and hands control back; M shows the map.

import { expect, test, type Page } from '@playwright/test';
import { boot, holdSim, play, state, watchErrors } from './helpers';

const dir = 'screenshots/latest';
test.setTimeout(300_000);

async function simWait(page: Page, seconds: number): Promise<void> {
  const t0 = (await state(page)).simTime as number;
  await page.waitForFunction((t) => (window as any).__game.state().simTime >= t, t0 + seconds, { timeout: 120_000, polling: 100 });
}

async function shot(page: Page, name: string): Promise<void> {
  if (process.env.SHOTS) await page.screenshot({ path: `${dir}/${name}.png` });
}

test('golden chips and photo mode', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await page.evaluate((q) => (window as any).__game.setQuality(q), process.env.QUALITY ?? 'low');
  await play(page);
  await page.evaluate(() => {
    const api = (window as any).__game;
    api.pauseTime(true);
    api.setTime(0.4);
  });
  let s = await state(page);
  console.log('chips:', s.chips, '/', s.chipsTotal);
  expect(s.chipsTotal).toBe(20);
  const money0 = s.money as number;

  // look at the nearest one, then walk into it
  const chip = await page.evaluate(() => {
    const api = (window as any).__game;
    const g = api.game;
    const c = g.life.chips.spots.find((x: any) => !x.air);
    api.teleport(c.pos.x - 4, c.pos.z);
    api.camera([c.pos.x - 2.2, c.pos.y + 0.6, c.pos.z + 1.2], [c.pos.x, c.pos.y, c.pos.z]);
    return { x: c.pos.x, y: c.pos.y, z: c.pos.z };
  });
  await simWait(page, 0.6);
  await shot(page, 'chip-close');
  await page.evaluate(() => (window as any).__game.camera(null));
  await page.evaluate((c) => (window as any).__game.teleport(c.x, c.z), chip);
  await simWait(page, 0.5);
  s = await state(page);
  console.log('after walking in:', { chips: s.chips, money: s.money });
  expect(s.chips).toBe(1);
  expect(s.money).toBe(money0 + 100);

  // photo mode
  await page.keyboard.press('KeyP');
  await page.waitForFunction(() => (window as any).__game.state().photo === true);
  const t0 = (await state(page)).simTime as number;
  const cam0 = await page.evaluate(() => (window as any).__game.game.cam.camera.position.toArray());
  await page.keyboard.down('KeyW');
  await page.keyboard.down('KeyE');
  await page.waitForTimeout(1200);
  await page.keyboard.up('KeyW');
  await page.keyboard.up('KeyE');
  await page.keyboard.down('ArrowLeft');
  await page.waitForTimeout(400);
  await page.keyboard.up('ArrowLeft');
  const cam1 = await page.evaluate(() => (window as any).__game.game.cam.camera.position.toArray());
  const t1 = (await state(page)).simTime as number;
  const hudHidden = await page.evaluate(() => document.querySelector('.hud')!.classList.contains('hidden'));
  console.log('photo:', { moved: Math.hypot(cam1[0] - cam0[0], cam1[1] - cam0[1], cam1[2] - cam0[2]), frozen: t1 - t0, hudHidden });
  expect(t1 - t0).toBeLessThan(0.05);
  expect(Math.hypot(cam1[0] - cam0[0], cam1[2] - cam0[2])).toBeGreaterThan(1);
  expect(hudHidden).toBe(true);
  await shot(page, 'photo-mode');
  const download = page.waitForEvent('download', { timeout: 20_000 });
  await page.keyboard.press('Enter');
  const d = await download;
  console.log('saved:', d.suggestedFilename());
  expect(d.suggestedFilename()).toMatch(/^smal-joyride-.*\.png$/);
  await page.keyboard.press('KeyP');
  await page.waitForFunction(() => (window as any).__game.state().photo === false);
  await holdSim(page, 'KeyW', 0.8, 60_000);
  s = await state(page);
  console.log('back:', { photo: s.photo, hud: await page.evaluate(() => document.querySelector('.hud')!.classList.contains('hidden')) });

  // the town map
  await page.keyboard.press('KeyM');
  await page.waitForFunction(() => (window as any).__game.state().map === true);
  const mapShown = await page.evaluate(() => getComputedStyle(document.querySelector('.citymap')!).display !== 'none');
  expect(mapShown).toBe(true);
  await page.waitForTimeout(300);
  await shot(page, 'map');
  await page.keyboard.press('KeyM');
  await page.waitForFunction(() => (window as any).__game.state().map === false);

  // found chips are remembered
  await boot(page);
  await play(page);
  s = await state(page);
  console.log('after reload:', s.chips);
  expect(s.chips).toBe(1);

  expect(s.nan).toBe(false);
  console.log('errors:', errors);
  expect(errors).toEqual([]);
});
