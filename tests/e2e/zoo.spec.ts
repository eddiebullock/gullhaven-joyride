// Wildacre Zoo, end to end: every animal is there, a car drives over the
// Harbour Bridge high above the water and onto the island, the herds of the
// Safari Plains are drawn when she gets there, the animals in the farm she
// can walk into keep to it, and nothing logs an error.

import { expect, test, type Page } from '@playwright/test';
import { boot, play, state, watchErrors } from './helpers';

test.setTimeout(420_000);

async function simWait(page: Page, seconds: number): Promise<void> {
  const t0 = (await state(page)).simTime as number;
  await page.waitForFunction((t) => (window as any).__game.state().simTime >= t, t0 + seconds, { timeout: 180_000, polling: 100 });
}

test('Wildacre Zoo: the bridge, the safari and the farm', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await page.evaluate(() => (window as any).__game.setQuality('low'));
  await play(page);

  let s = await state(page);
  console.log('zoo', JSON.stringify({ animals: s.zooAnimals, species: s.zooSpecies }));
  expect(s.zooAnimals).toBeGreaterThan(240);
  // 34 kinds in the zoo, and the farm's cows and horses on the Downs
  expect(s.zooSpecies).toBe(36);

  // the Harbour Bridge: a point a third of the way along, high over the water
  const deck = await page.evaluate(() => {
    const w = (window as any).__game.game.world;
    const r = w.roads.roads.find((x: any) => x.def.name === 'The Harbour Bridge');
    const k = Math.floor(r.pts.length / 3);
    const a = r.pts[k];
    const b = r.pts[k + 3];
    return { x: a.x, y: a.y, z: a.z, yaw: Math.atan2(b.x - a.x, b.z - a.z), sea: w.seaLevel as number };
  });
  console.log('deck', JSON.stringify(deck));
  expect(deck.y).toBeGreaterThan(deck.sea + 6);

  // into a car, onto the deck, gas towards the island: along it, still up high
  await page.evaluate(() => (window as any).__game.teleportTo('harbourBridge'));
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
  await page.keyboard.down('KeyW');
  await simWait(page, 2);
  await page.keyboard.up('KeyW');
  s = await state(page);
  const moved = Math.hypot(s.vehicle.x - deck.x, s.vehicle.z - deck.z);
  console.log('on the bridge', JSON.stringify({ moved, y: s.vehicle.y, x: s.vehicle.x }));
  expect(moved).toBeGreaterThan(8);
  expect(s.vehicle.y).toBeGreaterThan(deck.sea + 6);
  expect(s.vehicle.x).toBeGreaterThan(deck.x);
  await page.evaluate(() => (window as any).__game.exit());
  await simWait(page, 1.2);

  // the safari: the herds are drawn
  await page.evaluate(() => (window as any).__game.teleportTo('safari'));
  await simWait(page, 3);
  s = await state(page);
  console.log('safari', JSON.stringify({ drawn: s.zooDrawn }));
  expect(s.zooDrawn).toBeGreaterThan(8);

  // the farm, which she can walk into: its animals stay inside its fence
  await page.evaluate(() => (window as any).__game.teleport(486, 226));
  await simWait(page, 6);
  const farm = await page.evaluate(() => {
    const z = (window as any).__game.game.zooAnimals;
    return z.animals.filter((a: any) => a.pen.id === 'farm').map((a: any) => [a.x, a.z]);
  });
  console.log('farm', farm.length);
  expect(farm.length).toBeGreaterThan(30);
  for (const [x, z] of farm) {
    expect(x).toBeGreaterThan(418);
    expect(x).toBeLessThan(502);
    expect(z).toBeGreaterThan(188);
    expect(z).toBeLessThan(262);
  }
  s = await state(page);
  expect(s.zooDrawn).toBeGreaterThan(20);

  expect(errors).toEqual([]);
});
