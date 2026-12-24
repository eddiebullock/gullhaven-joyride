// Close-ups for checking the crime side: a patrol car with its beacons, a
// car on fire, an explosion, and people reacting. Run with SHOTS=1.

import { test, type Page } from '@playwright/test';
import { boot, play, state, watchErrors } from './helpers';

const dir = 'screenshots/latest';
test.skip(!process.env.SHOTS, 'set SHOTS=1 to take screenshots');
test.setTimeout(300_000);

async function simWait(page: Page, seconds: number): Promise<void> {
  const t0 = (await state(page)).simTime as number;
  await page.waitForFunction((t) => (window as any).__game.state().simTime >= t, t0 + seconds, { timeout: 120_000, polling: 100 });
}

test('crime close-ups', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await page.evaluate((q) => (window as any).__game.setQuality(q), process.env.QUALITY ?? 'medium');
  await play(page);
  const at = await page.evaluate(() => {
    const api = (window as any).__game;
    api.pauseTime(true);
    api.setTime(0.9);
    api.teleport(10, 184);
    api.game.hero.facing = Math.PI / 2;
    const id = api.spawn('police');
    const v = api.game.vehicles.find((o: any) => o.id === id);
    v.siren = true;
    v.headlightsOn = true;
    const p = v.phys.pos;
    return { x: p.x, y: p.y, z: p.z };
  });
  await simWait(page, 1);
  await page.evaluate((a) => (window as any).__game.camera([a.x + 4, a.y + 1.6, a.z + 5], [a.x, a.y + 0.3, a.z]), at);
  await simWait(page, 0.6);
  await page.screenshot({ path: `${dir}/crime-police-night.png` });

  // daylight, a car on fire next to it
  await page.evaluate(() => (window as any).__game.setTime(0.7));
  const car = await page.evaluate((a) => {
    const api = (window as any).__game;
    api.teleport(a.x - 14, a.z);
    api.game.hero.facing = -Math.PI / 2;
    const id = api.spawn('brannigan', 0x2f6db5);
    const v = api.game.vehicles.find((o: any) => o.id === id);
    v.hurt(500);
    const p = v.phys.pos;
    return { x: p.x, y: p.y, z: p.z };
  }, at);
  await simWait(page, 2.5);
  await page.evaluate((a) => (window as any).__game.camera([a.x + 6, a.y + 2.5, a.z + 7], [a.x, a.y + 0.5, a.z]), car);
  await simWait(page, 0.3);
  await page.screenshot({ path: `${dir}/crime-fire.png` });
  await simWait(page, 2.4);
  await page.screenshot({ path: `${dir}/crime-explosion.png` });
  await simWait(page, 3);
  await page.screenshot({ path: `${dir}/crime-wreck.png` });

  // people up close
  await page.evaluate(() => {
    const api = (window as any).__game;
    api.camera(null);
    api.teleportTo('market');
  });
  await simWait(page, 10);
  const ped = await page.evaluate(() => {
    const api = (window as any).__game;
    const h = api.game.hero.pos;
    let best: any = null;
    for (const p of api.game.life.peds.list) {
      if (!p.active) continue;
      const d = Math.hypot(p.pos.x - h.x, p.pos.z - h.z);
      if (!best || d < best.d) best = { p, d };
    }
    return best ? { x: best.p.pos.x, y: best.p.pos.y, z: best.p.pos.z } : null;
  });
  if (ped) {
    await page.evaluate((a) => (window as any).__game.camera([a.x + 2.5, a.y + 1.5, a.z + 2.5], [a.x, a.y + 1, a.z]), ped);
    await simWait(page, 0.4);
    await page.screenshot({ path: `${dir}/crime-person.png` });
  }
  console.log('errors:', errors);
});
