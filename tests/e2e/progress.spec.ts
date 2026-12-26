// Statistics and progress survive: stats count up while she plays, the save
// is written when the page is hidden or closed, a reload carries on where she
// was (with her car parked beside her), and a save code moves everything to a
// fresh device. Fails on any console error.

import { expect, test, type Page } from '@playwright/test';
import { boot, holdSim, play, state, watchErrors } from './helpers';

test.setTimeout(300_000);

function stored(page: Page): Promise<any> {
  return page.evaluate(() => JSON.parse(localStorage.getItem('gullhaven-joyride/v2') ?? 'null'));
}

test('stats and progress persist, and travel by save code', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await page.evaluate(() => (window as any).__game.setQuality('low'));
  await play(page);
  let s = await state(page);
  expect(s.stats.sessions).toBe(1);
  expect(s.stats.firstPlayed).toBeGreaterThan(0);

  // take a car and drive it
  await page.evaluate(() => {
    const g = (window as any).__game;
    const v = g.game.vehicles[0];
    g.teleport(v.phys.pos.x + 3, v.phys.pos.z);
  });
  await page.waitForTimeout(300);
  await page.keyboard.press('KeyF');
  await page.waitForFunction(() => (window as any).__game.state().hero.state === 'driving', null, { timeout: 20_000 });
  await holdSim(page, 'KeyW', 2.5);
  s = await state(page);
  const kind = s.vehicle.kind as string;
  expect(s.stats.carsTaken).toBe(1);
  expect(s.stats.distanceDriven).toBeGreaterThan(5);
  expect(s.stats.topSpeed).toBeGreaterThan(3);
  expect(s.stats.playTime).toBeGreaterThan(1);

  // closing or hiding the page writes the save, with where she is
  const before = (await stored(page))?.savedAt ?? 0;
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  const saved = await stored(page);
  expect(saved.version).toBe(2);
  expect(saved.savedAt).toBeGreaterThan(before);
  expect(saved.stats.distanceDriven).toBeGreaterThan(5);
  expect(saved.resume.vehicle).toBe(kind);
  const where = { x: saved.resume.x, z: saved.resume.z };

  // a reload carries on: same stats, back where she was, her car beside her
  await page.reload();
  await expect(page.getByTestId('play')).toBeVisible({ timeout: 120_000 });
  s = await state(page);
  expect(s.stats.distanceDriven).toBeGreaterThanOrEqual(saved.stats.distanceDriven);
  expect(s.stats.carsTaken).toBe(1);
  await play(page);
  s = await state(page);
  expect(s.stats.sessions).toBe(2);
  const off = Math.hypot(s.hero.x - where.x, s.hero.z - where.z);
  console.log('resumed', off.toFixed(1), 'm from where she left off');
  expect(off).toBeLessThan(30);
  const parked = await page.evaluate(
    ([k, x, z]) => (window as any).__game.game.vehicles.some((v: any) => v.kind === k && Math.hypot(v.phys.pos.x - (x as number), v.phys.pos.z - (z as number)) < 8),
    [kind, s.hero.x, s.hero.z],
  );
  expect(parked).toBe(true);
  await expect(page.locator('.toast', { hasText: 'Welcome back' })).toBeVisible();

  // the Progress screen and a save code
  await page.keyboard.press('Escape');
  await page.getByTestId('progress').click();
  await expect(page.getByTestId('progress-table')).toContainText('Vehicles taken');
  await page.getByRole('button', { name: 'Copy save code' }).click();
  const code = await page.getByTestId('save-code').inputValue();
  expect(code.startsWith('SMAL2.')).toBe(true);
  const distance = (await state(page)).stats.distanceDriven as number;

  // a fresh device: nothing saved, then load the code
  await page.evaluate(() => localStorage.clear());
  await page.evaluate(() => {
    (window as any).__game.game.replaced = true; // keep this page from saving over the wipe
  });
  await page.reload();
  await expect(page.getByTestId('play')).toBeVisible({ timeout: 120_000 });
  s = await state(page);
  expect(s.stats.distanceDriven).toBe(0);
  await play(page);
  await page.keyboard.press('Escape');
  await page.getByTestId('progress').click();
  await page.getByRole('button', { name: 'Load save code' }).click();
  await page.getByTestId('load-code').fill(code);
  await page.getByTestId('load-code-go').click();
  await expect(page.getByTestId('load-code-go')).toHaveText('Replace progress');
  await Promise.all([page.waitForEvent('load'), page.getByTestId('load-code-go').click()]);
  await expect(page.getByTestId('play')).toBeVisible({ timeout: 120_000 });
  s = await state(page);
  expect(s.stats.distanceDriven).toBeCloseTo(distance, 1);
  expect(s.stats.carsTaken).toBe(1);

  expect(errors, errors.join('\n')).toEqual([]);
});

test('levels: XP for what she does, a level up pays, and it all saves', async ({ page }) => {
  const errors = watchErrors(page);
  // a save from before levels: back pay for what it shows she has done
  await boot(page);
  await page.evaluate(() => {
    (window as any).__game.game.replaced = true; // keep this page from saving over it
    localStorage.setItem('gullhaven-joyride/v2', JSON.stringify({ version: 2, money: 100, stats: { carjacks: 10, robberies: 5 } }));
  });
  await page.reload();
  await boot(page);
  await play(page);
  // the rank row redraws on the next frame, which in software rendering can be a while
  const lvIs = (text: string) => expect(page.getByTestId('rank').locator('.lv')).toHaveText(text, { timeout: 30_000 });
  const xp0 = (await stored(page)).xp as number;
  expect(xp0).toBe(10 * 40 + 5 * 60);
  await lvIs('LV 4 Pebble');
  await expect(page.locator('.toast', { hasText: 'makes you level 4' })).toBeVisible({ timeout: 30_000 });

  // a golden chip's worth of XP: it shows in the feed, and it is level 5, a new rank, with cash
  const money0 = await page.evaluate(() => (window as any).__game.game.save.money as number);
  await page.evaluate(() => {
    const g = (window as any).__game.game;
    g.rank.award(900 - g.save.xp, 'Test');
  });
  await expect(page.locator('.xpfeed .xp', { hasText: 'Test' })).toBeVisible();
  await expect(page.locator('.banner.levelup')).toContainText('ROCKPOOL');
  await lvIs('LV 5 Rockpool');
  const money1 = await page.evaluate(() => (window as any).__game.game.save.money as number);
  expect(money1 - money0).toBe(500);

  // real play earns it too: a carjack's worth from the event bus
  const xp1 = await page.evaluate(() => (window as any).__game.game.save.xp as number);
  await page.evaluate(() => (window as any).__game.game.events.emit('player:carjack', { vehicleId: 1 }));
  expect(await page.evaluate(() => (window as any).__game.game.save.xp as number)).toBe(xp1 + 40);
  await expect(page.locator('.xpfeed .xp', { hasText: 'Carjack' })).toBeVisible();

  // the Progress screen shows the rank and the ladder
  await page.keyboard.press('Escape');
  await page.getByTestId('progress').click();
  await expect(page.getByTestId('rank-card')).toContainText('Level 5');
  await expect(page.getByTestId('rank-card')).toContainText('Rockpool');
  await expect(page.locator('.ranks .rstep.got')).toHaveCount(2);
  await page.keyboard.press('Escape');

  // saved, and still there after a reload
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  expect((await stored(page)).xp).toBe(xp1 + 40);
  await page.reload();
  await expect(page.getByTestId('play')).toBeVisible({ timeout: 120_000 });
  await play(page);
  await lvIs('LV 5 Rockpool');

  expect(errors, errors.join('\n')).toEqual([]);
});
