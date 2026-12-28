// Hollin Farm, end to end: the fields' animals are there and drawn when she
// arrives on the Downs, the turbines on the ridge turn, a car bowls one of
// the meadow's round bales over, and nothing logs an error.

import { expect, test, type Page } from '@playwright/test';
import { boot, play, state, watchErrors } from './helpers';

test.setTimeout(420_000);

async function simWait(page: Page, seconds: number): Promise<void> {
  const t0 = (await state(page)).simTime as number;
  await page.waitForFunction((t) => (window as any).__game.state().simTime >= t, t0 + seconds, { timeout: 180_000, polling: 100 });
}

test('Hollin Farm: the animals, the turbines and a bale', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await page.evaluate(() => (window as any).__game.setQuality('low'));
  await play(page);

  // the animals in the fields: as many as the plan, and drawn round the yard
  await page.evaluate(() => (window as any).__game.teleport(0, -560));
  await simWait(page, 3);
  const fields = await page.evaluate(() => {
    const z = (window as any).__game.game.zooAnimals;
    const ids = ['ewes', 'pigfield', 'orchard', 'paddock', 'cows'];
    return z.animals.filter((a: any) => ids.includes(a.pen.id)).map((a: any) => a.species);
  });
  const s = await state(page);
  console.log('farm', JSON.stringify({ animals: fields.length, drawn: s.zooDrawn, kinds: [...new Set(fields)] }));
  expect(fields.length).toBeGreaterThan(70);
  expect(fields).toContain('cow');
  expect(fields).toContain('horse');
  expect(s.zooDrawn).toBeGreaterThan(15);

  // the turbines turn
  const blade = () =>
    page.evaluate(() => {
      const r = (window as any).__game.game.world.farm.rotors;
      return Array.from(r.instanceMatrix.array.slice(0, 2) as number[]);
    });
  const b0 = await blade();
  await simWait(page, 1);
  const b1 = await blade();
  expect(Math.abs(b1[0]! - b0[0]!) + Math.abs(b1[1]! - b0[1]!)).toBeGreaterThan(0.01);

  // a car at a round bale in the meadow: it goes flying
  const bale = await page.evaluate(() => {
    const props = (window as any).__game.game.world.props.props as any[];
    const p = props.filter((q) => q.kind === 'bale').sort((a, b) => Math.hypot(a.home.x - 180, a.home.z + 522) - Math.hypot(b.home.x - 180, b.home.z + 522))[0];
    return { x: p.home.x, z: p.home.z };
  });
  await page.evaluate((b) => {
    const g = (window as any).__game;
    g.teleport(b.x - 3, b.z - 15);
    const id = g.spawn('swift');
    const v = g.game.vehicles.find((o: any) => o.id === id);
    v.phys.readState();
    const f = v.phys.fwd;
    g.teleport(v.phys.pos.x - f.z * 2.4, v.phys.pos.z + f.x * 2.4);
  }, bale);
  await simWait(page, 0.4);
  await page.evaluate(() => (window as any).__game.enterNearest());
  await page.waitForFunction(() => (window as any).__game.state().hero.state === 'driving', null, { timeout: 180_000 });
  await page.evaluate((b) => {
    const g = (window as any).__game;
    g.game.hero.vehicle.place(b.x, g.game.world.heightAt(b.x, b.z - 14) + 0.4, b.z - 14, 0);
  }, bale);
  await simWait(page, 0.5);
  await page.keyboard.down('KeyW');
  await simWait(page, 3);
  await page.keyboard.up('KeyW');
  const moved = await page.evaluate((b) => {
    const props = (window as any).__game.game.world.props.props as any[];
    const p = props.find((q) => q.kind === 'bale' && Math.abs(q.home.x - b.x) < 0.01 && Math.abs(q.home.z - b.z) < 0.01);
    const t = p.body.translation();
    return Math.hypot(t.x - b.x, t.z - b.z);
  }, bale);
  console.log('bale moved', moved.toFixed(2));
  expect(moved).toBeGreaterThan(1);

  expect(errors).toEqual([]);
});
