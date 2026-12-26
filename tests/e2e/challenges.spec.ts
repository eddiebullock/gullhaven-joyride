// Challenges and the minimap: stopping in a ring starts a countdown, a race
// runs through every checkpoint to a medal that pays once and is saved; a
// smash spree scores what she knocks over; a getaway ends when the heat does;
// leaving the car fails a race; Give up and Show the way work from the menu;
// the minimap shows while playing and its setting sticks. Fails on any
// console error.

import { expect, test, type Page } from '@playwright/test';
import { boot, levelCash, play, state, watchErrors } from './helpers';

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
  // money apart from level rewards (a gold medal is worth a level or two)
  const cash = async () => ((await state(page)).money as number) - (await levelCash(page));
  const money0 = await cash();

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
  expect((await cash()) - money0).toBe(500);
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
  expect((await cash()) - money0).toBe(500);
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

test('the foot race, the midnight run, drifting, big air and the beacon hunt', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await page.evaluate(() => (window as any).__game.setQuality('low'));
  await play(page);
  const list = await page.evaluate(() => (window as any).__game.challenges());
  for (const kind of ['run', 'drift', 'air', 'hunt']) expect(list.some((c: any) => c.kind === kind)).toBe(true);
  // no two start rings close enough to blur into one
  for (const a of list)
    for (const b of list) if (a.id !== b.id) expect(Math.hypot(a.start.x - b.start.x, a.start.z - b.start.z), `${a.id} and ${b.id}`).toBeGreaterThan(20);

  // the foot race: standing still in its ring starts it, checkpoints count on foot
  const run = list.find((c: any) => c.id === 'pier-sprint');
  expect(run.medals[2]).toBeLessThan(run.medals[1]);
  expect(run.medals[1]).toBeLessThan(run.medals[0]);
  await page.evaluate((c) => (window as any).__game.moveTo(c.start.x, c.start.z), run);
  await page.waitForFunction(() => (window as any).__game.state().challenge.phase === 'running', null, { timeout: 180_000 });
  await expect(page.getByTestId('challenge-panel')).toContainText('Pier Sprint');
  for (let i = 0; i < run.checkpoints.length; i++) {
    const p = run.checkpoints[i];
    await page.evaluate((p) => (window as any).__game.moveTo(p.x, p.z), p);
    if (i < run.checkpoints.length - 1) await page.waitForFunction((n) => (window as any).__game.state().challenge.cp >= n, i + 1, { timeout: 120_000 });
  }
  await page.waitForFunction(() => (window as any).__game.state().challenge.phase === 'idle', null, { timeout: 120_000 });
  let s = await state(page);
  expect(s.challenges['pier-sprint'].medal).toBe(3);

  // ...and turns a car away at the start
  await page.evaluate((c) => (window as any).__game.teleport(c.start.x + 30, c.start.z - 8), run);
  await simWait(page, 0.3);
  await takeCar(page);
  await page.evaluate((c) => (window as any).__game.moveTo(c.start.x, c.start.z, c.start.yaw), run);
  await simWait(page, 1.5);
  s = await state(page);
  expect(s.challenge.phase).toBe('idle');
  expect(s.challenge.prompt).toContain('On foot only');

  // the midnight run puts the clock to the middle of the night
  await page.evaluate(() => (window as any).__game.setTime(0.5));
  await page.evaluate(() => (window as any).__game.startChallenge('midnight'));
  s = await state(page);
  expect(s.time).toBeGreaterThan(0.9);
  await page.evaluate(() => (window as any).__game.game.challenges.giveUp());

  // drifting: going straight scores nothing, sliding sideways scores the metres
  const drift = list.find((c: any) => c.id === 'drift');
  await page.evaluate((c) => (window as any).__game.moveTo(c.start.x, c.start.z, c.start.yaw), drift);
  await simWait(page, 0.5);
  await page.evaluate(() => (window as any).__game.startChallenge('drift'));
  const shove = (sideways: boolean) =>
    page.evaluate((sideways) => {
      const v = (window as any).__game.game.hero.vehicle.phys;
      const f = v.fwd;
      const d = sideways ? { x: f.z, z: -f.x } : { x: f.x, z: f.z };
      v.body.setLinvel({ x: d.x * 14, y: 0, z: d.z * 14 }, true);
    }, sideways);
  await shove(false);
  await simWait(page, 0.3);
  expect((await state(page)).challenge.points).toBe(0);
  await shove(true);
  await simWait(page, 0.3);
  const slid = (await state(page)).challenge.points;
  expect(slid).toBeGreaterThan(1);
  await page.evaluate(() => (window as any).__game.challengeTime(44.95));
  await page.waitForFunction(() => (window as any).__game.state().challenge.phase === 'idle', null, { timeout: 120_000 });
  s = await state(page);
  expect(s.challenges.drift.best).toBeGreaterThanOrEqual(slid);

  // big air: a hop counts when the wheels come back down
  const air = list.find((c: any) => c.id === 'big-air');
  await page.evaluate((c) => (window as any).__game.moveTo(c.start.x, c.start.z, c.start.yaw), air);
  await simWait(page, 0.5);
  await page.evaluate(() => (window as any).__game.startChallenge('big-air'));
  await page.evaluate(() => {
    const g = (window as any).__game.game;
    const v = g.hero.vehicle;
    const p = v.phys.pos;
    v.place(p.x, p.y + 11, p.z, Math.atan2(v.phys.fwd.x, v.phys.fwd.z));
  });
  await simWait(page, 0.6);
  expect((await state(page)).challenge.points).toBe(0);
  await page.waitForFunction(() => (window as any).__game.state().challenge.points > 1, null, { timeout: 120_000 });
  const hop = (await state(page)).challenge.points;
  expect(hop).toBeLessThan(2.5);
  await page.evaluate(() => (window as any).__game.challengeTime(59.95));
  await page.waitForFunction(() => (window as any).__game.state().challenge.phase === 'idle', null, { timeout: 120_000 });
  s = await state(page);
  expect(s.challenges['big-air'].best).toBeCloseTo(hop, 1);
  await expect(page.locator('.banner .s')).toContainText('of air');

  // the beacon hunt: any order, in the car, the minimap after the nearest one left
  const hunt = list.find((c: any) => c.id === 'beacons');
  expect(hunt.checkpoints.length).toBe(8);
  const midnight = list.find((c: any) => c.id === 'midnight');
  console.log('hunt', Math.round(hunt.length), 'm', hunt.medals, '· midnight', Math.round(midnight.length), 'm', midnight.medals);
  expect(hunt.medals[2]).toBeLessThan(hunt.medals[1]);
  expect(hunt.medals[1]).toBeLessThan(hunt.medals[0]);
  await page.evaluate((c) => (window as any).__game.moveTo(c.start.x, c.start.z, c.start.yaw), hunt);
  await simWait(page, 0.5);
  await page.evaluate(() => (window as any).__game.startChallenge('beacons'));
  const beacons = [...hunt.checkpoints].reverse();
  for (let i = 0; i < beacons.length; i++) {
    const b = beacons[i];
    const aim = await page.evaluate(() => (window as any).__game.game.challenges.target);
    expect(aim).not.toBeNull();
    await page.evaluate((p) => (window as any).__game.moveTo(p.x, p.z), b);
    if (i < beacons.length - 1) await page.waitForFunction((n) => (window as any).__game.state().challenge.cp >= n, i + 1, { timeout: 120_000 });
    if (i === 0) await expect(page.getByTestId('challenge-panel')).toContainText('1 of 8 beacons');
  }
  await page.waitForFunction(() => (window as any).__game.state().challenge.phase === 'idle', null, { timeout: 120_000 });
  s = await state(page);
  expect(s.challenges.beacons.medal).toBe(3);

  // the golden chip hunt: eight chip spots, one in mid-air, grabbed within a sphere
  const chipHunt = list.find((c: any) => c.id === 'chip-hunt');
  expect(chipHunt.checkpoints.length).toBe(8);
  expect(chipHunt.medals[2]).toBeLessThan(chipHunt.medals[1]);
  console.log('chip hunt', Math.round(chipHunt.length), 'm', chipHunt.medals);
  const high = chipHunt.checkpoints.filter((p: any) => p.y > 5.5 && p.x > 100 && p.z > 200 && p.z < 230);
  expect(high.length).toBeGreaterThanOrEqual(1);
  await page.evaluate((c) => (window as any).__game.moveTo(c.start.x, c.start.z, c.start.yaw), chipHunt);
  await simWait(page, 0.5);
  await page.evaluate(() => (window as any).__game.startChallenge('chip-hunt'));
  // driving right under the airborne chip does not count
  const airChip = high.reduce((a: any, b: any) => (b.y > a.y ? b : a));
  await page.evaluate((p) => (window as any).__game.moveTo(p.x, p.z), airChip);
  await simWait(page, 0.4);
  expect((await state(page)).challenge.cp).toBe(0);
  for (let i = 0; i < chipHunt.checkpoints.length; i++) {
    const p = chipHunt.checkpoints[i];
    // put the car right on the chip, in the air if that is where it hangs
    await page.evaluate((p) => {
      const v = (window as any).__game.game.hero.vehicle;
      v.place(p.x, p.y - 0.4, p.z, Math.atan2(v.phys.fwd.x, v.phys.fwd.z));
    }, p);
    if (i < chipHunt.checkpoints.length - 1) await page.waitForFunction((n) => (window as any).__game.state().challenge.cp >= n, i + 1, { timeout: 120_000 });
  }
  await page.waitForFunction(() => (window as any).__game.state().challenge.phase === 'idle', null, { timeout: 120_000 });
  s = await state(page);
  expect(s.challenges['chip-hunt'].medal).toBe(3);

  // the Challenges screen names the new kinds
  await page.keyboard.press('Escape');
  await page.getByTestId('challenges').click();
  await expect(page.locator('.crow[data-id="pier-sprint"] .ckind')).toHaveText('Foot race');
  await expect(page.locator('.crow[data-id="drift"] .ctargets')).toContainText('m');
  await expect(page.locator('.crow[data-id="big-air"] .ctargets')).toContainText('of air');
  await expect(page.locator('.crow[data-id="beacons"] .ckind')).toHaveText('Hunt');
  await shot(page, 'challenge-list-new');
  console.log('errors:', errors);
  expect(errors).toEqual([]);
});

test('the speed trap, wrecking crew, holding out and the headland charge', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await page.evaluate(() => (window as any).__game.setQuality('low'));
  await play(page);
  const list = await page.evaluate(() => (window as any).__game.challenges());
  for (const id of ['speed-trap', 'wrecking', 'hold-out', 'headland']) expect(list.some((c: any) => c.id === id), id).toBe(true);

  // the headland charge is a race along the real roads
  const head = list.find((c: any) => c.id === 'headland');
  console.log('headland', Math.round(head.length), 'm', head.medals, head.checkpoints.length, 'checkpoints');
  expect(head.checkpoints.length).toBeGreaterThan(2);
  expect(head.medals[2]).toBeLessThan(head.medals[1]);

  // the speed trap: three passes through the camera, the best one counts
  const trap = list.find((c: any) => c.id === 'speed-trap');
  const gate = trap.checkpoints[0];
  await page.evaluate((c) => (window as any).__game.teleport(c.start.x, c.start.z + 12), trap);
  await simWait(page, 0.3);
  await takeCar(page);
  await page.evaluate((c) => (window as any).__game.moveTo(c.start.x, c.start.z, c.start.yaw), trap);
  await simWait(page, 0.5);
  await page.evaluate(() => (window as any).__game.startChallenge('speed-trap'));
  await expect(page.getByTestId('challenge-panel')).toContainText('Speed Trap');
  /** Fling her car through the camera from 20 m out at `speed` m/s (along the Front, which runs east to west). */
  const fling = (from: number, speed: number) =>
    page.evaluate(
      ({ g, from, speed }) => {
        const v = (window as any).__game.game.hero.vehicle;
        v.place(g.x + from * 20, g.y + 1, g.z, from > 0 ? -Math.PI / 2 : Math.PI / 2);
        v.phys.body.setLinvel({ x: -Math.sign(from) * speed, y: 0, z: 0 }, true);
      },
      { g: gate, from, speed },
    );
  await fling(1, 30);
  await page.waitForFunction(() => (window as any).__game.state().challenge.points > 0, null, { timeout: 120_000 });
  const first = (await state(page)).challenge.points as number;
  await fling(-1, 45);
  await page.waitForFunction((n) => (window as any).__game.state().challenge.points > n, first, { timeout: 120_000 });
  const second = (await state(page)).challenge.points as number;
  await fling(1, 25);
  await page.waitForFunction(() => (window as any).__game.state().challenge.phase === 'idle', null, { timeout: 120_000 });
  let s = await state(page);
  console.log('speed trap passes', first, second);
  expect(first).toBeGreaterThan(55);
  expect(first).toBeLessThan(70);
  expect(second).toBeGreaterThan(90);
  expect(s.challenges['speed-trap'].best).toBe(second);
  expect(s.challenges['speed-trap'].medal).toBe(second >= trap.medals[2] ? 3 : 2);

  // wrecking: every car she sets alight counts; one she did not, does not
  await page.evaluate(() => (window as any).__game.wanted(0));
  await page.evaluate(() => (window as any).__game.startChallenge('wrecking'));
  await page.evaluate(() => {
    const g = (window as any).__game;
    const h = g.game.hero;
    const ids = [0, 1, 2, 3].map((k) => g.game.spawnVehicle('pip', h.pos.x + 8 + k * 6, h.pos.y + 1, h.pos.z + 10, 0).id);
    for (const [k, id] of ids.entries()) {
      const v = g.game.vehicles.find((o: any) => o.id === id);
      g.game.life.combat.damageVehicle(v, 500, k < 3);
    }
  });
  await page.waitForFunction(() => (window as any).__game.state().challenge.points >= 3, null, { timeout: 120_000 });
  await simWait(page, 0.3);
  expect((await state(page)).challenge.points).toBe(3);
  await expect(page.getByTestId('challenge-panel')).toContainText('3 cars');
  await page.evaluate(() => (window as any).__game.challengeTime(59.95));
  await page.waitForFunction(() => (window as any).__game.state().challenge.phase === 'idle', null, { timeout: 120_000 });
  s = await state(page);
  expect(s.challenges.wrecking).toEqual({ best: 3, medal: 1 });

  // holding out: the heat climbs on a timer and comes back if she loses it;
  // being nicked ends it with the time she lasted
  await page.evaluate(() => (window as any).__game.wanted(0));
  await page.evaluate(() => (window as any).__game.startChallenge('hold-out'));
  await page.waitForFunction(() => (window as any).__game.state().heat >= 2, null, { timeout: 120_000 });
  await page.evaluate(() => (window as any).__game.challengeTime(26));
  await page.waitForFunction(() => (window as any).__game.state().heat >= 3, null, { timeout: 120_000 });
  await page.evaluate(() => (window as any).__game.wanted(0));
  await page.waitForFunction(() => (window as any).__game.state().heat >= 3, null, { timeout: 120_000 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.challengeTime(50);
    g.game.events.emit('player:nicked', {});
  });
  await page.waitForFunction(() => (window as any).__game.state().challenge.phase === 'idle', null, { timeout: 120_000 });
  s = await state(page);
  expect(s.challenges['hold-out'].medal).toBe(1);
  expect(s.challenges['hold-out'].best).toBeGreaterThanOrEqual(50);
  expect(s.challenges['hold-out'].best).toBeLessThan(55);
  // two minutes free is the gold
  await page.evaluate(() => (window as any).__game.wanted(0));
  await page.evaluate(() => (window as any).__game.startChallenge('hold-out'));
  await page.evaluate(() => (window as any).__game.challengeTime(119.95));
  await page.waitForFunction(() => (window as any).__game.state().challenge.phase === 'idle', null, { timeout: 120_000 });
  s = await state(page);
  expect(s.challenges['hold-out']).toEqual({ best: 120, medal: 3 });

  // the challenge list names the new kinds
  await page.evaluate(() => (window as any).__game.wanted(0));
  await page.keyboard.press('Escape');
  await page.getByTestId('challenges').click();
  await expect(page.locator('.crow.speed')).toContainText('Speed trap');
  await expect(page.locator('.crow.wreck')).toContainText('Wrecking');
  await expect(page.locator('.crow.survive')).toContainText('Hold out');
  expect(errors).toEqual([]);
});

test('the flying courses: rings in the sky, for the helicopter or the plane', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await play(page);
  const list = await page.evaluate(() => (window as any).__game.challenges());
  const sky = list.find((c: any) => c.id === 'sky-rings');
  const hop = list.find((c: any) => c.id === 'island-hop');
  expect(sky.kind).toBe('sky');
  expect(sky.checkpoints.length).toBe(7);
  expect(hop.checkpoints.length).toBe(11);
  console.log('sky rings', Math.round(sky.length), 'm', sky.medals, '· island hop', Math.round(hop.length), 'm', hop.medals);
  expect(sky.medals[2]).toBeLessThan(sky.medals[1]);
  expect(sky.checkpoints.every((p: any) => p.y > 30)).toBe(true);

  // the airfield's helicopter: stop in the ring and it counts down, sitting still
  const heli = await page.evaluate(() => {
    const g = (window as any).__game.game;
    const v = g.vehicles.find((o: any) => o.kind === 'kestrel' && o.phys.pos.z < -400);
    return { x: v.phys.pos.x, z: v.phys.pos.z };
  });
  await page.evaluate((p) => (window as any).__game.teleport(p.x + 3.5, p.z + 1), heli);
  await simWait(page, 0.4);
  expect(await page.evaluate(() => (window as any).__game.enterNearest())).toBe(true);
  await page.waitForFunction(() => (window as any).__game.game.hero.vehicle?.kind === 'kestrel' && (window as any).__game.state().hero.state === 'driving', null, { timeout: 120_000 });
  await page.evaluate((c) => (window as any).__game.moveTo(c.start.x, c.start.z, c.start.yaw), sky);
  await simWait(page, 0.3);
  console.log('in the ring:', JSON.stringify((await state(page)).challenge), await page.evaluate(() => {
    const p = (window as any).__game.game.hero.vehicle.phys;
    return { y: p.pos.y.toFixed(2), speed: p.speed.toFixed(2) };
  }));
  await page.waitForFunction(() => (window as any).__game.state().challenge.phase === 'countdown', null, { timeout: 120_000, polling: 100 });
  const y0 = await page.evaluate(() => (window as any).__game.game.hero.vehicle.phys.pos.y);
  await page.waitForFunction(() => (window as any).__game.state().challenge.phase === 'running', null, { timeout: 120_000, polling: 100 });
  const y1 = await page.evaluate(() => (window as any).__game.game.hero.vehicle.phys.pos.y);
  console.log('helicopter height through the countdown', (y1 - y0).toFixed(2));
  expect(Math.abs(y1 - y0)).toBeLessThan(0.5);
  await expect(page.getByTestId('challenge-panel')).toContainText('Ring 1 of 7');
  const aim = await page.evaluate(() => (window as any).__game.game.challenges.target);
  expect(aim.x).toBeCloseTo(sky.checkpoints[0].x, 0);
  // the next ring and the one after, and a beam: drawn
  expect(await page.evaluate(() => (window as any).__game.game.challenges.hoops.count)).toBe(2);
  expect(await page.evaluate(() => (window as any).__game.game.challenges.markers.count)).toBeGreaterThanOrEqual(1);
  if (process.env.SHOTS) {
    const r = sky.checkpoints[0];
    await page.evaluate((r) => (window as any).__game.camera([r.x - 70, r.y + 6, r.z + 12], [r.x, r.y, r.z]), r);
    await simWait(page, 0.3);
    await shot(page, 'sky-ring');
    await page.evaluate(() => (window as any).__game.camera(null));
  }
  // through every ring
  for (let i = 0; i < sky.checkpoints.length; i++) {
    const p = sky.checkpoints[i];
    await page.evaluate((p) => {
      const v = (window as any).__game.game.hero.vehicle;
      v.place(p.x, p.y - 1, p.z, Math.atan2(v.phys.fwd.x, v.phys.fwd.z));
    }, p);
    if (i < sky.checkpoints.length - 1) await page.waitForFunction((n) => (window as any).__game.state().challenge.cp >= n, i + 1, { timeout: 120_000 });
  }
  await page.waitForFunction(() => (window as any).__game.state().challenge.phase === 'idle', null, { timeout: 120_000 });
  let s = await state(page);
  expect(s.challenges['sky-rings'].medal).toBe(3);

  // down, out of the helicopter and into a car: the other start ring says what it needs
  await page.evaluate((c) => (window as any).__game.moveTo(c.start.x - 40, c.start.z, c.start.yaw), hop);
  await simWait(page, 0.5);
  await page.evaluate(() => (window as any).__game.exit());
  await page.waitForFunction(() => (window as any).__game.state().hero.state === 'foot', null, { timeout: 120_000 });
  // a car in the start ring is told what it needs
  await takeCar(page);
  await page.evaluate((c) => (window as any).__game.moveTo(c.start.x, c.start.z, c.start.yaw), hop);
  await simWait(page, 0.6);
  s = await state(page);
  expect(s.challenge.prompt).toContain('Needs an aircraft');
  expect(s.challenge.phase).toBe('idle');

  // the Challenges screen calls them Flying
  await page.keyboard.press('Escape');
  await page.getByTestId('challenges').click();
  await expect(page.locator('.crow[data-id="sky-rings"] .ckind')).toHaveText('Flying');
  await expect(page.locator('.crow[data-id="island-hop"] .ckind')).toHaveText('Flying');
  console.log('errors:', errors);
  expect(errors).toEqual([]);
});

test('the Drop Zone: out of the helicopter over the target, down under the parachute', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await play(page);
  const list = await page.evaluate(() => (window as any).__game.challenges());
  const drop = list.find((c: any) => c.id === 'drop-zone');
  expect(drop.kind).toBe('drop');
  const tgt = drop.checkpoints[0];
  console.log('drop zone target', tgt.x, tgt.z, Math.round(drop.length), 'm from the ring, medals', drop.medals);
  const heli = await page.evaluate(() => {
    const g = (window as any).__game.game;
    const v = g.vehicles.find((o: any) => o.kind === 'kestrel' && o.phys.pos.z < -400);
    return { x: v.phys.pos.x, z: v.phys.pos.z };
  });
  await page.evaluate((p) => (window as any).__game.teleport(p.x + 3.5, p.z + 1), heli);
  await simWait(page, 0.4);
  expect(await page.evaluate(() => (window as any).__game.enterNearest())).toBe(true);
  await page.waitForFunction(() => (window as any).__game.game.hero.vehicle?.kind === 'kestrel' && (window as any).__game.state().hero.state === 'driving', null, { timeout: 120_000 });
  await page.evaluate((c) => (window as any).__game.moveTo(c.start.x, c.start.z, c.start.yaw), drop);
  await page.waitForFunction(() => (window as any).__game.state().challenge.phase === 'running', null, { timeout: 120_000, polling: 100 });
  await expect(page.getByTestId('challenge-panel')).toContainText('Fly over the target');
  expect(await page.evaluate(() => (window as any).__game.game.challenges.bullseye.visible)).toBe(true);
  const aim = await page.evaluate(() => (window as any).__game.game.challenges.target);
  expect(aim.x).toBeCloseTo(tgt.x, 0);

  // fly out: 50 m over the grass, short of the target, pointing at it
  await page.evaluate((t) => {
    const v = (window as any).__game.game.hero.vehicle;
    v.place(t.x - 30, t.y + 50, t.z, Math.PI / 2);
  }, tgt);
  await simWait(page, 0.3);
  await page.evaluate(() => (window as any).__game.exit());
  await page.waitForFunction(() => (window as any).__game.game.hero.chuteReady, null, { timeout: 60_000, polling: 50 });
  await expect(page.getByTestId('challenge-panel')).toContainText('Open the parachute');
  await page.keyboard.press('Space');
  await page.waitForFunction(() => (window as any).__game.game.hero.chute, null, { timeout: 30_000, polling: 50 });
  await simWait(page, 1.2);
  await page.screenshot({ path: 'test-results/drop-zone.png' });
  await shot(page, 'drop-zone');
  await expect(page.getByTestId('challenge-panel')).toContainText('Steer for the middle');
  // a tidy final approach: just short of the middle and low, gliding at it
  await page.evaluate((t) => {
    const h = (window as any).__game.game.hero;
    h.facing = Math.PI / 2;
    h.teleport(t.x - 3, t.y + 1.2 + h.footOffset, t.z);
  }, tgt);
  await page.waitForFunction(() => (window as any).__game.state().challenge.phase === 'idle', null, { timeout: 120_000, polling: 50 });
  let s = await state(page);
  console.log('drop zone result', JSON.stringify(s.challenges['drop-zone']));
  expect(s.challenges['drop-zone'].best).toBeLessThan(10);
  expect(s.challenges['drop-zone'].medal).toBeGreaterThanOrEqual(2);
  expect(await page.evaluate(() => (window as any).__game.game.challenges.bullseye.visible)).toBe(false);

  // out on the ground is no jump at all
  await page.evaluate(() => (window as any).__game.startChallenge('drop-zone', false));
  await page.waitForFunction(() => (window as any).__game.state().challenge.phase === 'idle', null, { timeout: 60_000, polling: 50 });
  await expect(page.locator('.banner')).toContainText('Jump out in the air');
  // and a long drop with no parachute fails
  await page.evaluate((t) => {
    const g = (window as any).__game.game;
    g.hero.placeFeet(t.x + 40, t.y + 45, t.z);
    (window as any).__game.startChallenge('drop-zone', false);
  }, tgt);
  await page.waitForFunction(() => (window as any).__game.state().challenge.phase === 'idle', null, { timeout: 60_000, polling: 50 });
  await expect(page.locator('.banner')).toContainText('No parachute');
  s = await state(page);
  expect(s.challenges['drop-zone'].medal).toBeGreaterThanOrEqual(2);

  // the Challenges screen calls it Skydiving
  await page.keyboard.press('Escape');
  await page.getByTestId('challenges').click();
  await expect(page.locator('.crow[data-id="drop-zone"] .ckind')).toHaveText('Skydiving');
  console.log('errors:', errors);
  expect(errors).toEqual([]);
});
