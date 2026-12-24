// Soak: the autopilot drives Smal round the whole town for ten minutes of
// game time while police chase her and she is moved between districts. No
// errors, no NaN, no runaway bodies, cars, people or memory. SOAK=1 to run;
// SOAK_MIN sets the length in game minutes (default 10).

import { expect, test, type Page } from '@playwright/test';
import { boot, play, state, watchErrors } from './helpers';

test.skip(!process.env.SOAK, 'set SOAK=1 to run the soak test');
// a small window: software rendering in tests is the slow part
test.use({ viewport: { width: 640, height: 360 } });
const minutes = Number(process.env.SOAK_MIN ?? 10);
test.setTimeout(Math.max(30, minutes * 6) * 60_000);

async function simWait(page: Page, seconds: number): Promise<void> {
  const t0 = (await state(page)).simTime as number;
  await page.waitForFunction((t) => (window as any).__game.state().simTime >= t, t0 + seconds, { timeout: 600_000, polling: 250 });
}

const TOUR = ['market', 'front', 'docks', 'steps', 'lighthouse', 'pier', 'headland', 'spawn'];

test('soak', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await page.evaluate((q) => (window as any).__game.setQuality(q), process.env.QUALITY ?? 'low');
  await play(page);
  const rows: Record<string, unknown>[] = [];
  let heapAt2 = 0;
  for (let m = 0; m < minutes * 2; m++) {
    // every half minute: a new district, a car, the autopilot, and some trouble
    if ((await state(page)).hero.state === 'driving') {
      await page.evaluate(() => {
        const api = (window as any).__game;
        api.game.autopilot = false;
        api.exit();
      });
      await simWait(page, 2.5);
    }
    await page.evaluate((spot) => {
      const w = window as any;
      // park away the car this test spawned last time (players cannot spawn cars)
      if (w.__soakCar && w.__soakCar.driver === null) w.__soakCar.setActive(false);
      w.__soakCar = null;
      w.__game.teleportTo(spot);
    }, TOUR[m % TOUR.length]);
    await simWait(page, 1.5);
    // into a car: a parked one close by, or a fresh one on the nearest road
    for (let tries = 0; tries < 3 && (await state(page)).hero.state !== 'driving'; tries++) {
      await page.evaluate(() => {
        const api = (window as any).__game;
        const g = api.game;
        const h = g.hero.pos;
        let car: any = null;
        let bd = 25;
        for (const v of g.vehicles) {
          if (!v.active || v.wrecked || v.driver || v.burning) continue;
          const d = Math.hypot(v.phys.pos.x - h.x, v.phys.pos.z - h.z);
          if (d < bd) {
            bd = d;
            car = v;
          }
        }
        if (!car) {
          const pose = g.world.nearestRoad(h.x, h.z);
          car = g.spawnVehicle('swift', pose.x, pose.y + 0.3, pose.z, pose.yaw);
          (window as any).__soakCar = car;
        }
        const p = car.phys.pos;
        const r = car.phys.right;
        api.teleport(p.x + r.x * 2.2, p.z + r.z * 2.2);
      });
      await simWait(page, 0.6);
      await page.evaluate(() => (window as any).__game.enterNearest());
      await simWait(page, 1.4);
    }
    await page.evaluate((m) => {
      const api = (window as any).__game;
      api.game.autopilot = true;
      if (m % 3 === 1) api.wanted(3);
      if (m % 3 === 2) api.wanted(0);
    }, m);
    if (m % 4 === 3) {
      for (let i = 0; i < 3; i++) await page.keyboard.press('KeyQ');
    }
    await simWait(page, 25);
    const s = await state(page);
    if (m === 3) heapAt2 = s.heap;
    rows.push({
      min: ((m + 1) / 2).toFixed(1),
      at: TOUR[m % TOUR.length],
      hero: s.hero.state,
      speed: s.vehicle ? Math.round(s.vehicle.speed) : '-',
      vehicles: s.activeVehicles,
      traffic: s.traffic,
      peds: s.peds,
      police: s.police,
      heat: s.heat,
      bodies: s.bodies,
      calls: s.drawCalls,
      heapMB: Math.round(s.heap / 1e6),
      nan: s.nan,
    });
    console.log(JSON.stringify(rows[rows.length - 1]));
    expect(s.nan).toBe(false);
    expect(s.activeVehicles).toBeLessThan(42);
    expect(s.peds).toBeLessThan(52);
    expect(s.bodies).toBeLessThan(1500);
    expect(errors).toEqual([]);
  }
  console.table(rows);
  const last = await state(page);
  const growth = (last.heap - heapAt2) / 1e6;
  if (heapAt2 > 0) {
    console.log({ heapGrowthMB: growth.toFixed(1) });
    expect(growth).toBeLessThan(80);
  }
});
