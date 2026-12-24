// Drive, drift and crash for a look at tyre smoke, skid marks, sparks and
// splashes. Run with: SHOTS=1 npx playwright test fx

import { expect, test } from '@playwright/test';
import { boot, holdSim, play, state, watchErrors } from './helpers';

const dir = 'screenshots/latest';
test.skip(!process.env.SHOTS, 'set SHOTS=1 to take screenshots');
test.setTimeout(300_000);

async function simWait(page: import('@playwright/test').Page, seconds: number): Promise<void> {
  const t0 = (await state(page)).simTime as number;
  await page.waitForFunction((t) => (window as any).__game.state().simTime >= t, t0 + seconds, { timeout: 60_000, polling: 50 });
}

test('drift and splash', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await page.evaluate((q) => (window as any).__game.setQuality(q), process.env.QUALITY ?? 'medium');
  await play(page);
  await page.evaluate(() => {
    const api = (window as any).__game;
    api.pauseTime(true);
    const v = api.game.vehicles.find((o: any) => o.spec.kind === 'swift') ?? api.game.vehicles[0];
    const f = v.phys.fwd;
    api.teleport(v.phys.pos.x - f.z * 2.4, v.phys.pos.z + f.x * 2.4);
  });
  await simWait(page, 0.5);
  expect(await page.evaluate(() => (window as any).__game.enterNearest())).toBe(true);
  await page.waitForFunction(() => (window as any).__game.state().hero.state === 'driving', null, { timeout: 60_000 });
  const speed = () => page.evaluate(() => (window as any).__game.game.hero.vehicle?.phys.speed as number);
  console.log('speed at start', await speed());
  await holdSim(page, 'KeyW', 2.5);
  console.log('speed after 2.5 s throttle', await speed());
  const mark = await page.evaluate(() => {
    const p = (window as any).__game.game.hero.vehicle.phys.pos;
    return [p.x, p.y, p.z] as [number, number, number];
  });
  await page.evaluate(() => {
    const w = window as any;
    w.__maxSlip = 0;
    w.__slipTimer = setInterval(() => {
      const v = w.__game.game.hero.vehicle;
      if (!v) return;
      for (const wh of v.phys.wheels) if (wh.grounded) w.__maxSlip = Math.max(w.__maxSlip, Math.abs(wh.slip));
    }, 10);
  });
  await page.keyboard.down('KeyW');
  await page.keyboard.down('KeyD');
  await page.keyboard.down('Space');
  try {
    await simWait(page, 1.2);
    await page.screenshot({ path: `${dir}/fx-drift.png` });
    await simWait(page, 0.8);
  } finally {
    await page.keyboard.up('Space');
    await page.keyboard.up('KeyD');
    await page.keyboard.up('KeyW');
  }
  await simWait(page, 0.6);
  console.log('speed after drift', await speed(), 'max slip', await page.evaluate(() => (window as any).__maxSlip));
  console.log('skid quads', await page.evaluate(() => (window as any).__game.game.fx.skids.next));
  await page.evaluate((m) => (window as any).__game.camera([m[0] + 6, m[1] + 9, m[2] + 6], [m[0], m[1], m[2]]), mark);
  await simWait(page, 0.3);
  await page.screenshot({ path: `${dir}/fx-skids.png` });
  if (process.env.SKIDCHECK) {
    await page.evaluate((m) => {
      const fx = (window as any).__game.game.fx;
      for (let i = 0; i <= 20; i++) fx.skids.mark('check', m[0] + i * 0.3, m[1] - 0.3, m[2], 1, 0, 0.3, 1);
    }, mark);
    await simWait(page, 0.2);
    await page.screenshot({ path: `${dir}/fx-skidcheck.png` });
  }
  await page.evaluate(() => (window as any).__game.camera(null));
  // off the end of the pier
  await page.evaluate(() => {
    const api = (window as any).__game;
    const v = api.game.hero.vehicle;
    const p = api.game.world.landmarks.pierEnd;
    const y = api.game.physics.groundHeight(p.x, p.z, 40) ?? 3;
    v.place(p.x, y + 1, p.z, p.yaw);
    (window as any).__giveUp = api.state().simTime + 8;
  });
  await page.keyboard.down('KeyW');
  await page.keyboard.down('ShiftLeft');
  try {
    await page.waitForFunction(
      () => {
        const api = (window as any).__game;
        return api.game.hero.vehicle.phys.pos.y < api.game.world.seaLevel + 0.3 || api.state().simTime > (window as any).__giveUp;
      },
      null,
      { timeout: 90_000, polling: 30 },
    );
  } finally {
    await page.keyboard.up('ShiftLeft');
    await page.keyboard.up('KeyW');
  }
  await simWait(page, 0.15);
  await page.screenshot({ path: `${dir}/fx-splash.png` });
  await simWait(page, 0.4);
  await page.screenshot({ path: `${dir}/fx-splash2.png` });
  console.log('landmarks:', await page.evaluate(() => (window as any).__game.landmarks()));
  console.log('errors:', errors);
  expect(errors).toEqual([]);
});
