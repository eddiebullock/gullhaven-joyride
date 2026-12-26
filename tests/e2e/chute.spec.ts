// The parachute, end to end: she flies the helicopter up over the Downs,
// bails out (no dive roll in mid-air), is offered the parachute once she is
// falling clear, opens it with Space, glides at a steady sink, steers with
// the stick, and lands softly on her feet, unhurt. A drop with no parachute
// still ends in a tumble. Fails on any console error.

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

const hero = (page: Page) =>
  page.evaluate(() => {
    const h = (window as any).__game.game.hero;
    return {
      state: h.state as string,
      chute: h.chute as boolean,
      ready: h.chuteReady as boolean,
      vy: h.vel.y as number,
      speed: Math.hypot(h.vel.x, h.vel.z),
      facing: h.facing as number,
      health: h.health as number,
      drop: h.dropHeight() as number,
      grounded: h.grounded as boolean,
      swimming: h.swimming as boolean,
      x: h.pos.x as number,
      z: h.pos.z as number,
    };
  });

test('bail out of the helicopter and come down under the parachute', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await play(page);
  const heli = await page.evaluate(() => {
    const v = (window as any).__game.game.vehicles.find((c: any) => c.kind === 'kestrel');
    return { x: v.phys.pos.x, z: v.phys.pos.z };
  });
  await page.evaluate((h) => (window as any).__game.teleport(h.x + 3.5, h.z + 1), heli);
  await simWait(page, 0.5);
  expect(await page.evaluate(() => (window as any).__game.enterNearest())).toBe(true);
  await page.waitForFunction(() => (window as any).__game.state().hero.state === 'driving', null, { timeout: 120_000 });
  // over the west end of the runway, pointing east, so the glide comes down on the Downs
  await page.evaluate(() => (window as any).__game.moveTo(-110, -482, Math.PI / 2));
  await simWait(page, 0.5);
  // up, well clear of the ground
  await holdFor(page, 'Space', 9);
  const up = await page.evaluate(() => {
    const g = (window as any).__game.game;
    const p = g.hero.vehicle.phys;
    return p.pos.y - g.world.heightAt(p.pos.x, p.pos.z);
  });
  console.log('heli height', up.toFixed(1));
  expect(up).toBeGreaterThan(30);

  // out: no dive roll in mid-air, just falling clear
  await page.evaluate(() => (window as any).__game.exit());
  await page.waitForFunction(() => (window as any).__game.state().hero.state === 'foot', null, { timeout: 60_000 });
  let h = await hero(page);
  expect(h.state).toBe('foot');
  expect(h.chute).toBe(false);
  await page.waitForFunction(() => (window as any).__game.game.hero.chuteReady, null, { timeout: 60_000, polling: 50 });
  await expect(page.locator('.prompt')).toContainText('Open the parachute');
  await page.keyboard.press('Space');
  await page.waitForFunction(() => (window as any).__game.game.hero.chute, null, { timeout: 30_000, polling: 50 });
  await simWait(page, 2);
  h = await hero(page);
  console.log('gliding', h.vy.toFixed(2), 'm/s down,', h.speed.toFixed(1), 'm/s across,', h.drop.toFixed(1), 'm up');
  expect(h.chute).toBe(true);
  expect(h.vy).toBeGreaterThan(-6);
  expect(h.vy).toBeLessThan(-3);
  expect(h.speed).toBeGreaterThan(8);
  await page.screenshot({ path: 'test-results/chute-glide.png' });
  // the stick turns it
  const f0 = h.facing;
  await holdFor(page, 'KeyD', 1.5);
  h = await hero(page);
  const turned = Math.abs(Math.atan2(Math.sin(h.facing - f0), Math.cos(h.facing - f0)));
  console.log('turned', turned.toFixed(2), 'rad');
  expect(turned).toBeGreaterThan(0.5);
  // holding Space flares: slower down and across
  await page.keyboard.down('Space');
  try {
    await simWait(page, 1.5);
    h = await hero(page);
  } finally {
    await page.keyboard.up('Space');
  }
  console.log('flaring', h.vy.toFixed(2), h.speed.toFixed(1));
  if (h.chute) {
    expect(h.vy).toBeGreaterThan(-3.5);
    expect(h.speed).toBeLessThan(7);
  }
  // down on her feet, unhurt
  await page.waitForFunction(() => !(window as any).__game.game.hero.chute, null, { timeout: 180_000, polling: 50 });
  await simWait(page, 0.3);
  h = await hero(page);
  console.log('landed', h.state, 'health', h.health.toFixed(0), 'at', h.x.toFixed(0), h.z.toFixed(0), h.swimming ? 'in the sea' : 'on land');
  expect(h.state).not.toBe('tumble');
  expect(h.health).toBeGreaterThan(99);
  expect(h.swimming).toBe(false);
  expect(h.grounded).toBe(true);

  // the same drop without one is still a tumble
  await page.evaluate(() => {
    const g = (window as any).__game.game;
    const p = g.hero.pos;
    g.hero.placeFeet(p.x, g.world.heightAt(p.x, p.z) + 45, p.z);
  });
  await page.waitForFunction(() => (window as any).__game.game.hero.state === 'tumble', null, { timeout: 60_000, polling: 50 });
  expect(errors).toEqual([]);
});
