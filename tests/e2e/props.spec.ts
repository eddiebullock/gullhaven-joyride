// Smashables and stunts: drive into a bin and a street lamp and the smash
// count goes up; launch off the Yard Leap and the jump is scored. Nothing
// throws or goes NaN. Screenshots with SHOTS=1.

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

/** Put her in a fresh car `back` metres short of a target, aimed straight at it. */
async function lineUp(page: Page, kind: string, target: 'bin' | 'lamp' | { x: number; z: number; yaw: number }, back: number): Promise<void> {
  if ((await state(page)).hero.state === 'driving') {
    await page.evaluate(() => (window as any).__game.exit());
    await simWait(page, 1.5);
  }
  const ok = await page.evaluate(
    ({ kind, target, back }) => {
      const api = (window as any).__game;
      const g = api.game;
      let tx: number;
      let tz: number;
      let yaw: number;
      let sx: number;
      let sz: number;
      if (typeof target === 'object') {
        tx = target.x;
        tz = target.z;
        yaw = target.yaw;
        sx = tx - Math.sin(yaw) * back;
        sz = tz - Math.cos(yaw) * back;
      } else {
        // a bin near the market or a lamp on the front, approached from the road
        const m = g.world.landmarks[target === 'bin' ? 'market' : 'front'];
        let pts: { x: number; z: number }[];
        if (target === 'bin') {
          pts = (g.world.props as any).props.filter((p: any) => p.kind === 'bin').map((p: any) => ({ x: p.home.x, z: p.home.z }));
        } else {
          pts = g.world.features.streetLamps.map((l: any) => ({ x: l.base.x, z: l.base.z }));
        }
        pts.sort((a, b) => Math.hypot(a.x - m.x, a.z - m.z) - Math.hypot(b.x - m.x, b.z - m.z));
        let found = false;
        for (const p of pts.slice(0, 20)) {
          const road = g.world.roads.nearestPose(p.x, p.z);
          if (!road) continue;
          const fx = Math.sin(road.yaw);
          const fz = Math.cos(road.yaw);
          // come along the road from behind, at a shallow angle
          sx = road.x - fx * back;
          sz = road.z - fz * back;
          if (Math.hypot(sx - p.x, sz - p.z) < back * 0.7) {
            sx = road.x + fx * back;
            sz = road.z + fz * back;
          }
          tx = p.x;
          tz = p.z;
          yaw = Math.atan2(tx - sx, tz - sz);
          found = true;
          break;
        }
        if (!found) return false;
      }
      const sy = g.physics.groundHeight(sx!, sz!, 80) ?? g.world.heightAt(sx!, sz!);
      const v = g.spawnVehicle(kind, sx!, sy + 0.3, sz!, yaw!);
      const f = v.phys.fwd;
      api.teleport(sx! - Math.cos(yaw!) * 2.6, sz! + Math.sin(yaw!) * 2.6);
      (window as any).__lineUp = { id: v.id, f: [f.x, f.z] };
      return true;
    },
    { kind, target, back },
  );
  expect(ok).toBe(true);
  await simWait(page, 0.5);
  await page.evaluate(() => (window as any).__game.enterNearest());
  await simWait(page, 1.2);
}

test('smash props and score a jump', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await page.evaluate((q) => (window as any).__game.setQuality(q), process.env.QUALITY ?? 'low');
  await play(page);
  await page.evaluate(() => {
    const api = (window as any).__game;
    api.pauseTime(true);
    api.setTime(0.45);
    api.teleportTo('market');
    (window as any).__stunts = [];
    api.game.events.on('stunt:land', (e: unknown) => (window as any).__stunts.push(e));
  });
  await simWait(page, 2);
  const count = await page.evaluate(() => (window as any).__game.game.world.props.count);
  console.log('props:', count);
  expect(count).toBeGreaterThan(40);

  const before = (await state(page)).smashed as number;
  await lineUp(page, 'brannigan', 'bin', 16);
  await holdSim(page, 'KeyW', 3, 120_000);
  await shot(page, 'props-bin');
  let s = await state(page);
  console.log('after bin:', { smashed: s.smashed, hero: s.hero.state });
  expect(s.smashed).toBeGreaterThan(before);

  await lineUp(page, 'swift', 'lamp', 28);
  await holdSim(page, 'KeyW', 3.5, 120_000);
  await simWait(page, 0.6);
  await shot(page, 'props-lamp');
  s = await state(page);
  const lamps = await page.evaluate(() => (window as any).__game.game.world.props.broken.size);
  console.log('after lamp:', { smashed: s.smashed, lamps, speed: s.vehicle?.speed });
  expect(lamps).toBeGreaterThan(0);

  // the Yard Leap: centre (250, 20), lip facing west, run-up from the dock edge
  await lineUp(page, 'swift', { x: 250, z: 20, yaw: -Math.PI / 2 }, 25);
  await page.evaluate(() => {
    const w = window as any;
    w.__slowmo = 0;
    w.__slowTimer = setInterval(() => {
      if (w.__game.game.loop.timeScale < 1) w.__slowmo++;
    }, 50);
  });
  await page.keyboard.down('ShiftLeft');
  await holdSim(page, 'KeyW', 4, 180_000);
  await page.keyboard.up('ShiftLeft');
  await simWait(page, 2);
  await shot(page, 'props-jump');
  const stunts = await page.evaluate(() => (window as any).__stunts);
  const slowmo = await page.evaluate(() => (clearInterval((window as any).__slowTimer), (window as any).__slowmo));
  s = await state(page);
  console.log('stunts:', stunts, { slowmo, money: s.money, nan: s.nan });
  expect(stunts.length).toBeGreaterThan(0);
  expect(s.money).toBeGreaterThan(0);

  expect(s.nan).toBe(false);
  console.log('errors:', errors);
  expect(errors).toEqual([]);
});
