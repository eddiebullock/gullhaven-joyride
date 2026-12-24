// Challenges and the minimap: stopping in a ring starts a countdown, a race
// runs through every checkpoint to a medal that pays once and is saved; a
// smash spree scores what she knocks over; a getaway ends when the heat does;
// leaving the car fails a race; Give up and Show the way work from the menu;
// the minimap shows while playing and its setting sticks. Fails on any
// console error.

import { expect, test, type Page } from '@playwright/test';
import { boot, play, state, watchErrors } from './helpers';

const dir = 'screenshots/latest';
test.setTimeout(600_000);

async function shot(page: Page, name: string): Promise<void> {
  if (process.env.SHOTS) await page.screenshot({ path: `${dir}/${name}.png` });
}

// Every wait here is on game time with a generous wall-clock limit: software
// rendering in CI can run the world at a tenth of real time or less.
async function simWait(page: Page, seconds: number): Promise<void> {
  const t0 = (await state(page)).simTime as number;
  await page.waitForFunction((t) => (window as any).__game.state().simTime >= t, t0 + seconds, { timeout: 180_000, polling: 100 });
}

function stored(page: Page): Promise<any> {
  return page.evaluate(() => JSON.parse(localStorage.getItem('gullhaven-joyride/v2') ?? 'null'));
}

/** Spawn the fastest car beside her and get in. */
async function takeCar(page: Page): Promise<void> {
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
}

test('a race from the start ring to gold, with the minimap', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await page.evaluate(() => (window as any).__game.setQuality('low'));
  await play(page);
  await expect(page.getByTestId('minimap')).toBeVisible();
  expect((await state(page)).minimap).toBe(true);

  const list = await page.evaluate(() => (window as any).__game.challenges());
  expect(list.length).toBeGreaterThanOrEqual(8);
  for (const kind of ['race', 'smash', 'getaway']) expect(list.some((c: any) => c.kind === kind)).toBe(true);
  for (const c of list.filter((x: any) => x.kind === 'race')) {
    expect(c.checkpoints.length).toBeGreaterThanOrEqual(3);
    expect(c.medals[2]).toBeLessThan(c.medals[1]);
    expect(c.medals[1]).toBeLessThan(c.medals[0]);
  }
  const race = list.find((c: any) => c.id === 'harbour');
  const money0 = (await state(page)).money as number;

  // drive up to the ring and stop: the countdown starts by itself
  await page.evaluate((c) => (window as any).__game.teleport(c.start.x + 14, c.start.z + 6), race);
  await simWait(page, 0.3);
  await takeCar(page);
  await page.evaluate((c) => (window as any).__game.moveTo(c.start.x + 1, c.start.z, c.start.yaw), race);
  await page.waitForFunction(() => (window as any).__game.state().challenge.phase === 'countdown', null, { timeout: 180_000 });
  await expect(page.getByTestId('challenge-panel')).toBeVisible();
  await page.waitForFunction(() => (window as any).__game.state().challenge.phase === 'running', null, { timeout: 180_000 });
  await simWait(page, 0.5);
  await shot(page, 'challenge-race');

  // every checkpoint in turn (teleports: this checks the rules, not the driving)
  for (let i = 0; i < race.checkpoints.length; i++) {
    const p = race.checkpoints[i];
    await page.evaluate((p) => (window as any).__game.moveTo(p.x, p.z), p);
    if (i < race.checkpoints.length - 1) await page.waitForFunction((n) => (window as any).__game.state().challenge.cp >= n, i + 1, { timeout: 120_000 });
  }
  await page.waitForFunction(() => (window as any).__game.state().challenge.phase === 'idle', null, { timeout: 120_000 });
  await shot(page, 'challenge-gold');
  let s = await state(page);
  expect(s.challenges.harbour.medal).toBe(3);
  expect(s.challenges.harbour.best).toBeLessThan(race.medals[2]);
  expect(s.money - money0).toBe(500);
  expect(s.stats.challengesDone).toBe(1);
  await expect(page.locator('.banner .t')).toHaveText('GOLD');
  const saved = await stored(page);
  expect(saved.challenges.harbour.medal).toBe(3);

  // gold again pays nothing more
  await page.evaluate(() => (window as any).__game.startChallenge('harbour'));
  for (const p of race.checkpoints) {
    await page.evaluate((p) => (window as any).__game.moveTo(p.x, p.z), p);
    await simWait(page, 0.1);
  }
  await page.waitForFunction(() => (window as any).__game.state().challenge.phase === 'idle', null, { timeout: 120_000 });
  s = await state(page);
  expect(s.money - money0).toBe(500);
  expect(s.stats.challengesDone).toBe(2);

  // the stunt ends at once if her car is put back (a sea landing never lands)
  await page.evaluate(() => (window as any).__game.startChallenge('jumpers'));
  expect((await state(page)).challenge.phase).toBe('running');
  await page.evaluate(() => {
    const g = (window as any).__game.game;
    g.resetVehicle(g.hero.vehicle);
  });
  s = await state(page);
  expect(s.challenge.phase).toBe('idle');
  expect(s.challenges.jumpers).toBeUndefined();
  await expect(page.locator('.banner .t')).toHaveText('FAILED');
  console.log('errors:', errors);
  expect(errors).toEqual([]);
});

test('smash, getaway, failing, giving up and the menus', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await page.evaluate(() => (window as any).__game.setQuality('low'));
  await play(page);

  // on foot a ring needs her to stand still for over a second, and running
  // off during the countdown calls it off
  const ring = await page.evaluate(() => (window as any).__game.challenges().find((c: any) => c.id === 'market-smash').start);
  await page.evaluate((r) => (window as any).__game.moveTo(r.x, r.z), ring);
  await simWait(page, 0.9);
  expect((await state(page)).challenge.phase).toBe('idle');
  await page.waitForFunction(() => (window as any).__game.state().challenge.phase === 'countdown', null, { timeout: 120_000 });
  await expect(page.locator('.chal')).toContainText('run off to cancel');
  await page.evaluate((r) => (window as any).__game.moveTo(r.x + 9, r.z), ring);
  await simWait(page, 0.2);
  expect((await state(page)).challenge.phase).toBe('idle');

  // smash: points per thing, the medal when the clock runs out
  await page.evaluate(() => (window as any).__game.teleportTo('market'));
  await page.evaluate(() => (window as any).__game.startChallenge('market-smash'));
  await page.evaluate(() => {
    const g = (window as any).__game.game;
    for (let i = 0; i < 26; i++) g.events.emit('smash', { kind: 'bin', byPlayer: true });
    g.events.emit('smash', { kind: 'lamp', byPlayer: true });
    g.events.emit('smash', { kind: 'gull', byPlayer: true });
    g.events.emit('smash', { kind: 'bin', byPlayer: false });
  });
  let s = await state(page);
  expect(s.challenge.points).toBe(31);
  await shot(page, 'challenge-smash');
  await page.evaluate(() => (window as any).__game.challengeTime(44.95));
  await page.waitForFunction(() => (window as any).__game.state().challenge.phase === 'idle', null, { timeout: 120_000 });
  s = await state(page);
  expect(s.challenges['market-smash']).toEqual({ best: 31, medal: 3 });

  // getaway: heat arrives at GO; losing it finishes
  await page.evaluate(() => (window as any).__game.startChallenge('leg-it'));
  s = await state(page);
  expect(s.heat).toBeGreaterThanOrEqual(2);
  await simWait(page, 0.5);
  await page.evaluate(() => (window as any).__game.wanted(0));
  await page.waitForFunction(() => (window as any).__game.state().challenge.phase === 'idle', null, { timeout: 120_000 });
  s = await state(page);
  expect(s.challenges['leg-it'].medal).toBe(3);

  // the stunt: the first proper landing is the score
  await page.evaluate(() => (window as any).__game.startChallenge('jumpers'));
  await page.evaluate(() => (window as any).__game.game.events.emit('stunt:land', { distance: 73.4, airtime: 2.1, best: false }));
  await page.waitForFunction(() => (window as any).__game.state().challenge.phase === 'idle', null, { timeout: 120_000 });
  s = await state(page);
  expect(s.challenges.jumpers.medal).toBe(3);
  expect(s.challenges.jumpers.best).toBeCloseTo(73.4, 1);

  // a race on foot fails after a few seconds out of a vehicle, and saves nothing
  await page.evaluate(() => (window as any).__game.startChallenge('hill'));
  await simWait(page, 7);
  s = await state(page);
  expect(s.challenge.phase).toBe('idle');
  expect(s.challenges.hill).toBeUndefined();
  await expect(page.locator('.banner .t')).toHaveText('FAILED');

  // Give up from the pause menu
  await page.evaluate(() => (window as any).__game.startChallenge('cones'));
  await page.keyboard.press('Escape');
  await page.getByTestId('give-up').click();
  s = await state(page);
  expect(s.challenge.phase).toBe('idle');
  expect(s.paused).toBe(false);
  expect(s.challenges.cones).toBeUndefined();

  // the Challenges screen: every one listed, Show the way sets a waypoint
  await page.keyboard.press('Escape');
  await page.getByTestId('challenges').click();
  const rows = page.locator('[data-testid="challenge-list"] .crow');
  expect(await rows.count()).toBeGreaterThanOrEqual(8);
  await expect(page.locator('.crow[data-id="market-smash"] .cmedal')).toHaveText('Gold');
  await shot(page, 'challenge-list');
  await page.locator('.crow[data-id="lighthouse"] button').click();
  s = await state(page);
  expect(s.paused).toBe(false);
  expect(s.waypoint).not.toBeNull();

  // the minimap setting hides it and sticks
  await expect(page.getByTestId('minimap')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByTestId('minimap-setting').getByText('Off').click();
  await page.getByTestId('resume').click();
  await simWait(page, 0.2);
  expect((await state(page)).minimap).toBe(false);
  expect((await stored(page)).settings.minimap).toBe(false);
  await page.keyboard.press('Escape');
  await page.getByTestId('minimap-setting').getByText('On').click();
  await page.getByTestId('resume').click();
  await simWait(page, 0.2);
  expect((await state(page)).minimap).toBe(true);

  // the map hides the minimap and shows the challenge starts
  await page.keyboard.press('KeyM');
  await page.waitForFunction(() => (window as any).__game.state().map === true);
  expect((await state(page)).minimap).toBe(false);
  await expect(page.locator('.citymap .legend .challenge')).toBeVisible();
  await shot(page, 'challenge-map');
  await page.keyboard.press('KeyM');
  await page.waitForFunction(() => (window as any).__game.state().map === false);

  // progress counts them
  await page.keyboard.press('Escape');
  await page.getByTestId('progress').click();
  await expect(page.getByTestId('progress-table')).toContainText('Gold medals');
  console.log('errors:', errors);
  expect(errors).toEqual([]);
});
