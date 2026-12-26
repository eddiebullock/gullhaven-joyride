// Highwater, end to end: a car on the High Bridge drives along the deck high
// over the strait; a car that ends up in the water beside it is put back on
// the deck, not on the sea bed; she can stand on the deck; the downtown towers
// are solid to the top; the camp gate's barrier lifts as she comes up to it.
// Fails on any console error.

import { expect, test, type Page } from '@playwright/test';
import { boot, play, state, watchErrors } from './helpers';

test.setTimeout(420_000);

async function simWait(page: Page, seconds: number): Promise<void> {
  const t0 = (await state(page)).simTime as number;
  await page.waitForFunction((t) => (window as any).__game.state().simTime >= t, t0 + seconds, { timeout: 180_000, polling: 100 });
}

test('Highwater: the High Bridge, the towers and the camp gate', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await page.evaluate(() => (window as any).__game.setQuality('low'));
  await play(page);

  // a point a third of the way across the span, and the way along the road
  const deck = await page.evaluate(() => {
    const r = (window as any).__game.game.world.roads.roads.find((x: any) => x.def.name === 'The High Bridge');
    const span = r.pts.filter((p: any) => p.span);
    const k = Math.floor(span.length / 3);
    const a = span[k];
    const b = span[k + 2];
    return { x: a.x, y: a.y, z: a.z, yaw: Math.atan2(b.x - a.x, b.z - a.z), n: span.length };
  });
  console.log('deck', JSON.stringify(deck));
  expect(deck.y).toBeGreaterThan(25);

  // into a fast car on the west approach, then onto the deck, pointing along it
  await page.evaluate(() => (window as any).__game.teleport(244, -462));
  await simWait(page, 0.3);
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
  await page.waitForFunction(() => (window as any).__game.state().hero.state === 'driving', null, { timeout: 180_000 });
  await page.evaluate((d) => (window as any).__game.game.hero.vehicle.place(d.x, d.y + 0.4, d.z, d.yaw), deck);
  await simWait(page, 0.5);

  // gas: along the deck, still high above the water
  await page.keyboard.down('KeyW');
  await simWait(page, 2);
  await page.keyboard.up('KeyW');
  let s = await state(page);
  const moved = Math.hypot(s.vehicle.x - deck.x, s.vehicle.z - deck.z);
  console.log('after the gas', JSON.stringify({ moved, y: s.vehicle.y, speed: s.vehicle.speed }));
  expect(moved).toBeGreaterThan(8);
  expect(s.vehicle.y).toBeGreaterThan(25);

  // in the water beside the bridge: R puts the car back on the deck
  await page.evaluate((d) => (window as any).__game.game.hero.vehicle.place(d.x + 4, 0.5, d.z + 30, d.yaw), deck);
  await simWait(page, 0.3);
  await page.keyboard.press('KeyR');
  await simWait(page, 0.6);
  s = await state(page);
  console.log('after R', JSON.stringify({ x: s.vehicle.x, y: s.vehicle.y, z: s.vehicle.z }));
  expect(s.vehicle.y).toBeGreaterThan(25);

  // out on foot, on the deck
  await page.evaluate(() => (window as any).__game.exit());
  await simWait(page, 1.2);
  s = await state(page);
  console.log('on foot', JSON.stringify(s.hero));
  expect(s.hero.state).toBe('foot');
  expect(s.hero.y).toBeGreaterThan(25);

  // the towers are solid to the roof: a ray from above stops high up
  const roofs = await page.evaluate(() => {
    const g = (window as any).__game.game;
    const lots = g.world.highwater.lots.slice().sort((a: any, b: any) => b.height - a.height);
    return lots.slice(0, 4).map((l: any) => ({ h: l.height, y0: l.y0, hit: g.physics.groundHeight(l.x, l.z, 600) }));
  });
  console.log('roofs', JSON.stringify(roofs));
  expect(roofs.length).toBe(4);
  for (const r of roofs) expect(r.hit - r.y0).toBeGreaterThan(r.h * 0.8);

  // the camp gate: the barrier is down, and lifts as she walks up to it
  const arm = () => page.evaluate(() => (window as any).__game.game.world.highwater.barrier.rotation.x as number);
  expect(await arm()).toBeGreaterThan(-0.1);
  await page.evaluate(() => (window as any).__game.teleport(462, -560));
  await simWait(page, 2);
  const lifted = await arm();
  console.log('barrier', lifted);
  expect(lifted).toBeLessThan(-0.8);

  console.log('errors:', errors);
  expect(errors).toEqual([]);
});
