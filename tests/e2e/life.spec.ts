// Street life: traffic and people appear, shooting scares them, heat brings
// the police, and nothing goes NaN or throws. Screenshots with SHOTS=1.

import { expect, test, type Page } from '@playwright/test';
import { boot, holdSim, play, state, watchErrors } from './helpers';

const dir = 'screenshots/latest';
test.setTimeout(420_000);

async function simWait(page: Page, seconds: number): Promise<void> {
  const t0 = (await state(page)).simTime as number;
  await page.waitForFunction((t) => (window as any).__game.state().simTime >= t, t0 + seconds, { timeout: 120_000, polling: 100 });
}

async function shot(page: Page, name: string): Promise<void> {
  if (process.env.SHOTS) await page.screenshot({ path: `${dir}/${name}.png` });
}

test('street life', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await page.evaluate((q) => (window as any).__game.setQuality(q), process.env.QUALITY ?? 'low');
  await play(page);
  await page.evaluate(() => {
    const api = (window as any).__game;
    api.pauseTime(true);
    api.setTime(0.72);
    api.teleportTo('market');
  });
  await simWait(page, 8);
  let s = await state(page);
  console.log('after 8 s:', { traffic: s.traffic, peds: s.peds, vehicles: s.activeVehicles });
  expect(s.traffic).toBeGreaterThan(2);
  expect(s.peds).toBeGreaterThan(4);
  await shot(page, 'life-market');

  // gunfire: people run, heat rises
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('KeyQ');
    await simWait(page, 0.4);
  }
  await shot(page, 'life-gunfire');
  s = await state(page);
  console.log('after shots:', { heat: s.heat, money: s.money });

  // police come
  await page.evaluate(() => (window as any).__game.wanted(2.5));
  await simWait(page, 12);
  s = await state(page);
  console.log('police:', { responding: s.police, heat: s.heat, health: s.health });
  expect(s.police).toBeGreaterThan(0);
  await shot(page, 'life-police');

  // take a car and drive through it all for a bit
  await page.evaluate(() => {
    const api = (window as any).__game;
    const g = api.game;
    const h = g.hero.pos;
    let best: any = null;
    for (const v of g.vehicles) {
      if (!v.active || v.wrecked) continue;
      const d = Math.hypot(v.phys.pos.x - h.x, v.phys.pos.z - h.z);
      if (!best || d < best.d) best = { v, d };
    }
    if (best) {
      const f = best.v.phys.fwd;
      api.teleport(best.v.phys.pos.x - f.z * 2.4, best.v.phys.pos.z + f.x * 2.4);
    }
  });
  await simWait(page, 0.4);
  await page.evaluate(() => (window as any).__game.enterNearest());
  await simWait(page, 1);
  await holdSim(page, 'KeyW', 4, 120_000);
  await shot(page, 'life-chase');
  s = await state(page);
  console.log('end:', { hero: s.hero.state, heat: s.heat, health: s.health, money: s.money, nan: s.nan });
  expect(s.nan).toBe(false);
  console.log('errors:', errors);
  expect(errors).toEqual([]);
});
