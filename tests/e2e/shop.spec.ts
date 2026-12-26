// The shops, end to end: stop in a shop's ring and it opens; buy guns,
// grenades, a rocket launcher and body armour, an outfit, a car and an
// upgrade with real clicks; the guns fire (and the explosives explode), the
// outfit changes her, the car is hers and tuned, Gear brings it round, and
// all of it is still there after a reload. Fails on any console error.

import { expect, test, type Page } from '@playwright/test';
import { boot, play, state, watchErrors } from './helpers';

test.setTimeout(600_000);

async function simWait(page: Page, seconds: number): Promise<void> {
  const t0 = (await state(page)).simTime as number;
  await page.waitForFunction((t) => (window as any).__game.state().simTime >= t, t0 + seconds, { timeout: 180_000, polling: 100 });
}

/** Walk into a shop's ring (placed there, standing still) and wait for it to open. */
async function visit(page: Page, id: string): Promise<void> {
  await page.evaluate((id) => {
    const g = (window as any).__game;
    const s = g.stores().find((x: any) => x.id === id);
    g.teleport(s.x, s.z);
  }, id);
  await page.waitForFunction((id) => (window as any).__game.state().paused === true && document.querySelector('.panel')?.getAttribute('data-store') === id, id, {
    timeout: 120_000,
  });
  await expect(page.getByTestId('store')).toBeVisible();
}

/** Press a key that picks a gun, and wait for a frame to take it. */
async function pickGun(page: Page, key: string, id: string): Promise<void> {
  await page.keyboard.press(key);
  await page.waitForFunction((id) => (window as any).__game.state().shop.gun === id, id, { timeout: 60_000 });
}

async function closeStore(page: Page): Promise<void> {
  await page.getByTestId('store-close').click();
  await page.waitForFunction(() => (window as any).__game.state().paused === false);
}

/** Park a car in front of her, `d` metres away, and face her at it. */
async function target(page: Page, d: number): Promise<number> {
  return page.evaluate((d) => {
    const g = (window as any).__game;
    const h = g.game.hero;
    const yaw = h.facing;
    const x = h.pos.x + Math.sin(yaw) * d;
    const z = h.pos.z + Math.cos(yaw) * d;
    const y = g.game.physics.groundHeight(x, z, h.pos.y + 20) ?? h.pos.y;
    return g.game.spawnVehicle('brannigan', x, y + 0.3, z, yaw + Math.PI / 2).id as number;
  }, d);
}

const carState = (page: Page, id: number) =>
  page.evaluate((id) => {
    const v = (window as any).__game.game.vehicles.find((x: any) => x.id === id);
    return v ? { health: v.health, burning: v.burning, wrecked: v.wrecked } : null;
  }, id);

test('the shops: guns and explosives, an outfit, a car and its upgrades, all saved', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await page.evaluate(() => (window as any).__game.setQuality('low'));
  await play(page);
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.wanted(0);
    g.game.save.settings.wardens = false;
    (window as any).__booms = 0;
    g.game.events.on('explosion', () => ((window as any).__booms += 1));
  });

  // three shops, clear of every challenge ring, and none of them robbable
  const stores = await page.evaluate(() => (window as any).__game.stores());
  expect(stores.map((s: any) => s.id).sort()).toEqual(['clothes', 'guns', 'motors']);
  const list = await page.evaluate(() => (window as any).__game.challenges());
  for (const s of stores) for (const c of list) expect(Math.hypot(s.x - c.start.x, s.z - c.start.z), `${s.id} and ${c.id}`).toBeGreaterThan(20);
  const robbable = await page.evaluate((stores) => {
    const spots = (window as any).__game.game.life.shops.spots as { x: number; z: number }[];
    return stores.map((s: any) => Math.min(...spots.map((p) => Math.hypot(p.x - s.x, p.z - s.z))));
  }, stores);
  for (const d of robbable) expect(d).toBeGreaterThan(6);

  // Bang Bang Bargains: too poor at first, then guns, grenades, a rocket launcher and armour
  await page.evaluate(() => (window as any).__game.setMoney(1000));
  await visit(page, 'guns');
  await expect(page.getByTestId('shop-cash')).toHaveText('$1,000');
  await page.getByTestId('buy-rattler').click();
  await expect(page.locator('.panel .status')).toContainText('Needs $1,500 more');
  await page.evaluate(() => (window as any).__game.setMoney(100_000));
  await page.getByTestId('buy-rattler').click();
  await expect(page.locator('.crow[data-id="rattler"] .cmedal')).toHaveText('In hand');
  for (const id of ['thunderclap', 'grenades', 'rocket', 'vest']) await page.getByTestId(`buy-${id}`).click();
  let s = await state(page);
  expect(s.shop.guns).toEqual(['pea', 'rattler', 'thunderclap', 'grenades', 'rocket']);
  expect(s.shop.gun).toBe('rocket');
  expect(s.shop.vest).toBe(true);
  expect(s.money).toBe(100_000 - 2500 - 4000 - 5000 - 12000 - 2000);
  expect(s.stats.cashSpent).toBe(25_500);
  await closeStore(page);
  // the ring waits for her to leave before it opens again
  await simWait(page, 1.5);
  expect((await state(page)).paused).toBe(false);

  // the rocket: a direct hit sets a car off
  await page.evaluate(() => (window as any).__game.teleport(205, 20));
  await simWait(page, 0.3);
  const car1 = await target(page, 16);
  await simWait(page, 0.5);
  await page.keyboard.press('KeyQ');
  await page.waitForFunction(() => (window as any).__booms >= 1, null, { timeout: 120_000 });
  // set alight by the hit, it goes up a moment later
  await page.waitForFunction(
    (id) => {
      const v = (window as any).__game.game.vehicles.find((x: any) => x.id === id);
      return !v || v.wrecked;
    },
    car1,
    { timeout: 120_000 },
  );
  await simWait(page, 0.5);

  // grenades (the fourth gun she owns, key 4): lobbed, a bounce, then a bang
  await pickGun(page, 'Digit4', 'grenades');
  const booms = await page.evaluate(() => (window as any).__booms as number);
  const car2 = await target(page, 12);
  await simWait(page, 0.3);
  await page.keyboard.press('KeyQ');
  await simWait(page, 0.3);
  expect(await page.evaluate(() => (window as any).__game.game.life.combat.projectileMesh.count)).toBeGreaterThan(0);
  await page.waitForFunction((n) => (window as any).__booms > n, booms, { timeout: 120_000 });
  const hurt = await carState(page, car2);
  expect(hurt === null || hurt.health < 100 || hurt.burning > 0).toBe(true);

  // the Rattler (key 2) keeps firing while Shoot is held
  await pickGun(page, 'Digit2', 'rattler');
  const shots0 = (await state(page)).stats.shotsFired as number;
  await page.keyboard.down('KeyQ');
  await simWait(page, 1);
  await page.keyboard.up('KeyQ');
  const fired = ((await state(page)).stats.shotsFired as number) - shots0;
  console.log('rattler shots in a second', fired);
  expect(fired).toBeGreaterThan(5);
  // V swaps to the next gun she owns
  await pickGun(page, 'KeyV', 'thunderclap');

  // Sandy Bottoms: an outfit changes her at once
  const jacket0 = (await state(page)).jacket;
  await visit(page, 'clothes');
  await page.getByTestId('buy-night').click();
  await expect(page.locator('.crow[data-id="night"] .cmedal')).toHaveText('Wearing');
  s = await state(page);
  expect(s.shop.outfit).toBe('night');
  expect(s.jacket).not.toBe(jacket0);
  expect(s.jacket).toBe(0x1f2128);
  await closeStore(page);

  // Gullhaven Motors: a yellow Swift Nine of her own, then a tuned engine
  await visit(page, 'motors');
  await page.locator('.crow[data-id="swift"] .swatches.pick button').nth(2).click();
  await page.getByTestId('buy-swift').click();
  s = await state(page);
  expect(s.shop.cars).toEqual([{ kind: 'swift', color: 0xf2c14e }]);
  expect(s.myCar).toMatchObject({ kind: 'swift', owned: true, color: 0xf2c14e });
  const accel0 = s.myCar.accel as number;
  await page.getByTestId('upgrade-engine').click();
  await page.getByTestId('upgrade-armour').click();
  s = await state(page);
  expect(s.shop.upgrades.engine).toBe(1);
  expect(s.myCar.accel).toBeCloseTo(accel0 * 1.1, 3);
  expect(s.myCar.armour).toBe(0.75);
  await expect(page.locator('.crow[data-id="car-0"]')).toContainText('Swift Nine');
  await closeStore(page);

  // Gear, from the menu: bring her car round somewhere else
  await page.evaluate(() => (window as any).__game.teleport(-60, 120));
  await simWait(page, 0.3);
  await page.keyboard.press('Escape');
  await page.getByTestId('gear-button').click();
  await expect(page.locator('.crow[data-id="rocket"]')).toBeVisible();
  await expect(page.locator('.crow[data-id="longtom"]')).toHaveCount(0);
  await page.getByTestId('call-0').click();
  await page.waitForFunction(() => (window as any).__game.state().paused === false);
  s = await state(page);
  const mine = await page.evaluate(() => {
    const g = (window as any).__game.game;
    const v = g.myCar;
    return { d: Math.hypot(v.phys.pos.x - g.hero.pos.x, v.phys.pos.z - g.hero.pos.z), cars: g.vehicles.filter((x: any) => x.owned).length };
  });
  expect(mine.d).toBeLessThan(40);
  expect(mine.cars).toBe(1);
  await page.screenshot({ path: 'test-results/shop-car.png' }).catch(() => undefined);

  // everything is still hers after a reload
  await page.evaluate(() => (window as any).__game.persist('test'));
  await page.reload();
  await expect(page.getByTestId('play')).toBeVisible({ timeout: 120_000 });
  s = await state(page);
  expect(s.shop.guns).toEqual(['pea', 'rattler', 'thunderclap', 'grenades', 'rocket']);
  expect(s.shop.gun).toBe('thunderclap');
  expect(s.shop.outfit).toBe('night');
  expect(s.shop.vest).toBe(true);
  expect(s.shop.cars).toEqual([{ kind: 'swift', color: 0xf2c14e }]);
  expect(s.shop.upgrades).toMatchObject({ engine: 1, armour: 1 });
  expect(s.jacket).toBe(0x1f2128);
  expect(s.stats.cashSpent).toBeGreaterThan(25_500);
  expect(s.nan).toBe(false);
  expect(errors, errors.join('\n')).toEqual([]);
});
