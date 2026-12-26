// Biscuit, her dog, end to end: at her heel from the start, trots after her,
// sits when she stops, is back at her heel after a teleport, hops into a car
// with her and out again, and comes down with her under the parachute.
// Fails on any console error.

import { expect, test, type Page } from '@playwright/test';
import { boot, play, state, watchErrors } from './helpers';

test.setTimeout(400_000);

async function simWait(page: Page, seconds: number): Promise<void> {
  const t0 = (await state(page)).simTime as number;
  await page.waitForFunction((t) => (window as any).__game.state().simTime >= t, t0 + seconds, { timeout: 180_000, polling: 100 });
}

async function holdFor(page: Page, key: string, seconds: number): Promise<void> {
  await page.keyboard.down(key);
  try {
    await simWait(page, seconds);
  } finally {
    await page.keyboard.up(key);
  }
}

const dog = (page: Page) =>
  page.evaluate(() => {
    const g = (window as any).__game.game;
    const d = g.dog;
    const h = g.hero;
    return {
      mode: d.mode as string,
      sitting: d.sitting as boolean,
      visible: d.root.visible as boolean,
      gap: Math.hypot(d.pos.x - h.pos.x, d.pos.z - h.pos.z),
      x: d.pos.x as number,
      z: d.pos.z as number,
      above: d.pos.y - g.world.heightAt(d.pos.x, d.pos.z),
    };
  });

test('Biscuit goes everywhere she goes', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await play(page);
  await simWait(page, 0.5);
  let d = await dog(page);
  console.log('at the start', JSON.stringify(d));
  expect(d.visible).toBe(true);
  expect(d.mode).toBe('follow');
  expect(d.gap).toBeLessThan(4);

  // she runs off; he keeps up
  await holdFor(page, 'KeyW', 3);
  d = await dog(page);
  console.log('after a run', d.gap.toFixed(1), 'm behind');
  expect(d.gap).toBeLessThan(6);
  expect(d.above).toBeGreaterThan(-0.5);
  // she stops; he catches up and sits
  await simWait(page, 3);
  d = await dog(page);
  console.log('stopped', JSON.stringify(d));
  expect(d.gap).toBeLessThan(3.2);
  expect(d.gap).toBeGreaterThan(0.6);
  expect(d.sitting).toBe(true);
  await page.screenshot({ path: 'test-results/dog-sit.png' });
  if (process.env.SHOTS) {
    const at = await page.evaluate(() => {
      const d = (window as any).__game.game.dog.pos;
      return { x: d.x, y: d.y, z: d.z };
    });
    await page.evaluate((a) => (window as any).__game.camera([a.x + 1.6, a.y + 0.9, a.z + 1.2], [a.x, a.y + 0.35, a.z]), at);
    await simWait(page, 0.3);
    await page.screenshot({ path: 'screenshots/latest/dog-close.png' });
    await page.screenshot({ path: 'test-results/dog-close.png' });
    await page.evaluate(() => (window as any).__game.camera(null));
  }

  // a teleport across town: he is there too
  await page.evaluate(() => (window as any).__game.teleportTo('market'));
  await simWait(page, 0.5);
  d = await dog(page);
  expect(d.gap).toBeLessThan(4);

  // into a car with her, and out again at the other end
  await page.evaluate(() => {
    const g = (window as any).__game;
    const id = g.spawn('swift');
    const v = g.game.vehicles.find((o: any) => o.id === id);
    v.phys.readState();
    const f = v.phys.fwd;
    g.teleport(v.phys.pos.x - f.z * 2.4, v.phys.pos.z + f.x * 2.4);
  });
  await simWait(page, 0.4);
  await page.evaluate(() => (window as any).__game.enterNearest());
  await page.waitForFunction(() => (window as any).__game.state().hero.state === 'driving', null, { timeout: 120_000 });
  await simWait(page, 0.3);
  d = await dog(page);
  expect(d.mode).toBe('ride');
  expect(d.visible).toBe(false);
  await holdFor(page, 'KeyW', 2);
  d = await dog(page);
  expect(d.gap).toBeLessThan(2.5);
  await page.keyboard.down('KeyS');
  await page.waitForFunction(() => (window as any).__game.game.hero.vehicle.phys.speed < 2, null, { timeout: 60_000 });
  await page.keyboard.up('KeyS');
  await page.evaluate(() => (window as any).__game.exit());
  await page.waitForFunction(() => (window as any).__game.state().hero.state === 'foot', null, { timeout: 60_000 });
  await simWait(page, 0.4);
  d = await dog(page);
  expect(d.mode).toBe('follow');
  expect(d.visible).toBe(true);
  expect(d.gap).toBeLessThan(4);

  // a big drop: she holds him, and he lands with her
  await page.evaluate(() => {
    const g = (window as any).__game.game;
    g.hero.facing = Math.PI / 2;
    g.hero.placeFeet(-60, g.world.heightAt(-60, -560) + 60, -560);
  });
  await page.waitForFunction(() => (window as any).__game.game.hero.chuteReady, null, { timeout: 60_000, polling: 50 });
  await simWait(page, 0.1);
  expect((await dog(page)).mode).toBe('carried');
  await page.keyboard.press('Space');
  await page.waitForFunction(() => (window as any).__game.game.hero.chute, null, { timeout: 30_000, polling: 50 });
  await simWait(page, 1);
  d = await dog(page);
  expect(d.mode).toBe('carried');
  expect(d.gap).toBeLessThan(1);
  await page.screenshot({ path: 'test-results/dog-chute.png' });
  await page.waitForFunction(() => !(window as any).__game.game.hero.chute, null, { timeout: 180_000, polling: 50 });
  await simWait(page, 0.5);
  d = await dog(page);
  console.log('landed', JSON.stringify(d));
  expect(d.mode).toBe('follow');
  expect(d.gap).toBeLessThan(4);
  expect(Math.abs(d.above)).toBeLessThan(1);
  expect(errors).toEqual([]);
});
