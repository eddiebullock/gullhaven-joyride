// The Big Biscuit, end to end: a car drives off the quay, up the stern ramp
// and onto the deck, and R on board rights it where it is; up in the
// wheelhouse E sounds the horn; and Box Hopper
// counts each beacon from its own floor, not from the floor below, through
// to a medal. Fails on any console error.

import { expect, test, type Page } from '@playwright/test';
import { boot, play, state, watchErrors } from './helpers';

const dir = 'screenshots/latest';
test.setTimeout(480_000);

async function shot(page: Page, name: string): Promise<void> {
  if (process.env.SHOTS) await page.screenshot({ path: `${dir}/${name}.png` });
}

async function simWait(page: Page, seconds: number): Promise<void> {
  const t0 = (await state(page)).simTime as number;
  await page.waitForFunction((t) => (window as any).__game.state().simTime >= t, t0 + seconds, { timeout: 180_000, polling: 100 });
}

/** Put her feet down exactly here (a ray from above would find a roof first). */
const stand = (page: Page, x: number, y: number, z: number) => page.evaluate(([x, y, z]) => (window as any).__game.game.hero.placeFeet(x, y + 0.05, z), [x, y, z]);

test('the Big Biscuit: drive aboard, sound the horn, hop the boxes', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await page.evaluate(() => (window as any).__game.setQuality('low'));
  await play(page);

  // a fast car on the quay road, pointing at the foot of the stern ramp
  await page.evaluate(() => (window as any).__game.teleport(166, 72));
  await simWait(page, 0.3);
  await page.evaluate(() => {
    const g = (window as any).__game;
    const id = g.spawn('swift');
    const v = g.game.vehicles.find((o: any) => o.id === id);
    v.place(168, 2.9, 76, Math.PI / 2);
    g.teleport(168, 72.5);
  });
  await simWait(page, 0.4);
  await page.evaluate(() => (window as any).__game.enterNearest());
  await page.waitForFunction(() => (window as any).__game.state().hero.state === 'driving', null, { timeout: 180_000 });
  await page.evaluate(() => (window as any).__game.game.hero.vehicle.place(168, 2.9, 76, Math.PI / 2));
  await simWait(page, 0.4);
  await page.keyboard.down('KeyW');
  await page.waitForFunction(() => ((window as any).__game.state().vehicle?.x ?? 0) > 212, null, { timeout: 240_000, polling: 100 });
  await page.keyboard.up('KeyW');
  await page.keyboard.down('KeyS');
  await simWait(page, 0.8);
  await page.keyboard.up('KeyS');
  let s = await state(page);
  console.log('aboard', JSON.stringify({ x: s.vehicle.x, y: s.vehicle.y, z: s.vehicle.z, speed: s.vehicle.speed }));
  expect(s.vehicle.y).toBeGreaterThan(6.5);
  expect(s.vehicle.z).toBeGreaterThan(70.5);
  expect(s.vehicle.z).toBeLessThan(80.5);
  await shot(page, 'ship-aboard');

  // on its roof on the deck: R puts it upright where it is, not back on the quay road
  const before = await page.evaluate(() => {
    const v = (window as any).__game.game.hero.vehicle;
    v.phys.readState();
    const p = v.phys.pos;
    v.phys.body.setRotation({ x: 1, y: 0, z: 0, w: 0 }, true);
    return { x: p.x, z: p.z };
  });
  await simWait(page, 0.5);
  await page.keyboard.press('KeyR');
  await simWait(page, 0.6);
  s = await state(page);
  console.log('after R', JSON.stringify({ x: s.vehicle.x, y: s.vehicle.y, z: s.vehicle.z, up: s.vehicle.up }));
  expect(s.vehicle.y).toBeGreaterThan(6.5);
  expect(Math.hypot(s.vehicle.x - before.x, s.vehicle.z - before.z)).toBeLessThan(4);

  // out, and up to the wheelhouse: the horn
  await page.evaluate(() => (window as any).__game.exit());
  await simWait(page, 0.8);
  await page.evaluate(() => {
    const g = (window as any).__game.game;
    (window as any).__sounds = [];
    const play = g.audio.play.bind(g.audio);
    g.audio.play = (name: string, o?: unknown) => {
      (window as any).__sounds.push(name);
      return play(name, o);
    };
  });
  await stand(page, 273, 22, 87.5);
  await simWait(page, 0.5);
  s = await state(page);
  expect(s.hero.y).toBeGreaterThan(21.5);
  await expect(page.locator('.prompt')).toContainText('Sound the horn');
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => (window as any).__sounds.includes('shipHorn'), null, { timeout: 60_000 });
  await shot(page, 'ship-wheelhouse');

  // Box Hopper: a beacon counts from its own floor only
  const hunt = await page.evaluate(() => (window as any).__game.challenges().find((c: any) => c.id === 'box-hopper'));
  expect(hunt.checkpoints.length).toBe(8);
  await page.evaluate(() => (window as any).__game.startChallenge('box-hopper'));
  expect((await state(page)).challenge.phase).toBe('running');
  // the first beacon is on a stack three high; the stack beside it is two high
  const b0 = hunt.checkpoints[0];
  await stand(page, b0.x, b0.y - 2.6, b0.z - 2.65);
  await simWait(page, 0.5);
  expect((await state(page)).challenge.cp).toBe(0);
  for (let i = 0; i < hunt.checkpoints.length; i++) {
    const b = hunt.checkpoints[i];
    await stand(page, b.x, b.y, b.z);
    await page.waitForFunction((n) => (window as any).__game.state().challenge.cp >= n || (window as any).__game.state().challenge.phase === 'idle', i + 1, { timeout: 120_000 });
  }
  await page.waitForFunction(() => (window as any).__game.state().challenge.phase === 'idle', null, { timeout: 60_000 });
  s = await state(page);
  console.log('box hopper', JSON.stringify(s.challenges['box-hopper']));
  expect(s.challenges['box-hopper'].medal).toBe(3);

  console.log('errors:', errors);
  expect(errors).toEqual([]);
});
