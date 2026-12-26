// Boats and aircraft, end to end: three speedboats float at their moorings
// and a helicopter waits on its pad; she swims out to a boat, drives it,
// resets it (it stays on the water) and swims away; she flies the helicopter
// up, along and back down, which is never scored as a stunt, and it cannot
// start a challenge or come back on a road after a reload. Then up the Notch
// to the Downs, where the plane rolls down the runway, takes off on Space,
// flies itself level and resets onto its wheels. Fails on any console error.

import { expect, test, type Page } from '@playwright/test';
import { boot, play, state, watchErrors } from './helpers';

test.setTimeout(600_000);

async function simWait(page: Page, seconds: number): Promise<void> {
  const t0 = (await state(page)).simTime as number;
  await page.waitForFunction((t) => (window as any).__game.state().simTime >= t, t0 + seconds, { timeout: 180_000, polling: 100 });
}

/** Hold a key for some game time. */
async function holdFor(page: Page, key: string, seconds: number): Promise<void> {
  await page.keyboard.down(key);
  try {
    await simWait(page, seconds);
  } finally {
    await page.keyboard.up(key);
  }
}

const ride = (page: Page) =>
  page.evaluate(() => {
    const g = (window as any).__game.game;
    const v = g.hero.vehicle;
    if (!v) return null;
    const p = v.phys;
    return {
      kind: v.kind,
      x: p.pos.x,
      y: p.pos.y,
      z: p.pos.z,
      up: p.up.y,
      speed: p.speed,
      rotor: p.rotor,
      flying: p.flying,
      floor: g.world.heightAt(p.pos.x, p.pos.z),
    };
  });

test('boats float and go, the helicopter flies, and neither breaks anything', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await page.evaluate(() => (window as any).__game.setQuality('low'));
  await play(page);
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.wanted(0);
    g.game.save.settings.wardens = false;
    (window as any).__stunts = 0;
    g.game.events.on('stunt:land', () => ((window as any).__stunts += 1));
  });

  // three boats afloat at their moorings, the helicopter on its pad
  const fleet = await page.evaluate(() =>
    (window as any).__game.game.vehicles
      .filter((v: any) => v.kind === 'skipjack' || v.kind === 'kestrel')
      .map((v: any) => ({ kind: v.kind, x: v.phys.pos.x, y: v.phys.pos.y, z: v.phys.pos.z, up: v.phys.up.y })),
  );
  console.log('fleet', JSON.stringify(fleet.map((v: any) => [v.kind, Math.round(v.x), v.y.toFixed(2), Math.round(v.z)])));
  const boats = fleet.filter((v: any) => v.kind === 'skipjack');
  expect(boats.length).toBe(3);
  for (const b of boats) {
    expect(b.y).toBeGreaterThan(-0.2);
    expect(b.y).toBeLessThan(0.5);
    expect(b.up).toBeGreaterThan(0.97);
  }
  const heli = fleet.find((v: any) => v.kind === 'kestrel');
  expect(heli).toBeTruthy();
  expect(heli.up).toBeGreaterThan(0.97);

  // swim out to the boat off the beach and climb in
  const boat = boats.find((b: any) => b.x > 50 && b.x < 80)!;
  await page.evaluate((b) => (window as any).__game.teleport(b.x + 3, b.z), boat);
  await simWait(page, 0.5);
  expect((await state(page)).hero.state).toBe('foot');
  await page.evaluate(() => (window as any).__game.enterNearest());
  await page.waitForFunction(() => (window as any).__game.state().hero.state === 'driving', null, { timeout: 120_000 });
  expect((await ride(page))!.kind).toBe('skipjack');
  // full throttle out to sea: quick, afloat, upright
  await holdFor(page, 'KeyW', 3);
  let r = (await ride(page))!;
  console.log('boat after 3 s', r.speed.toFixed(1), 'm/s at y', r.y.toFixed(2));
  expect(r.speed).toBeGreaterThan(10);
  expect(r.y).toBeGreaterThan(-0.4);
  expect(r.up).toBeGreaterThan(0.85);
  // a turn, then a reset: it stays on the water, never on a road
  await holdFor(page, 'KeyD', 1);
  await page.keyboard.press('KeyR');
  await simWait(page, 0.5);
  r = (await ride(page))!;
  expect(r.floor).toBeLessThan(-1);
  expect(r.y).toBeLessThan(0.6);
  // out of the boat and into the sea
  await page.evaluate(() => (window as any).__game.exit());
  await page.waitForFunction(() => (window as any).__game.state().hero.state === 'foot', null, { timeout: 120_000 });
  expect(await page.evaluate(() => (window as any).__game.game.hero.swimming)).toBe(true);

  // the helicopter: on the pad, rotor still
  await page.evaluate((h) => (window as any).__game.teleport(h.x + 3.5, h.z + 1), heli);
  await simWait(page, 0.5);
  await page.evaluate(() => (window as any).__game.enterNearest());
  await page.waitForFunction(() => (window as any).__game.state().hero.state === 'driving', null, { timeout: 120_000 });
  r = (await ride(page))!;
  expect(r.kind).toBe('kestrel');
  const pad = r.y;
  // Space climbs once the rotor is up
  await holdFor(page, 'Space', 5);
  r = (await ride(page))!;
  console.log('heli after 5 s of Space', (r.y - pad).toFixed(1), 'm up, rotor', r.rotor.toFixed(2));
  expect(r.rotor).toBeGreaterThan(0.85);
  expect(r.flying).toBe(true);
  expect(r.y - pad).toBeGreaterThan(8);
  // forward: it flies the way it points and holds its height
  const before = r;
  await holdFor(page, 'KeyW', 3);
  r = (await ride(page))!;
  console.log('heli after 3 s forward', r.speed.toFixed(1), 'm/s, height change', (r.y - before.y).toFixed(1));
  expect(r.speed).toBeGreaterThan(12);
  expect(Math.abs(r.y - before.y)).toBeLessThan(4);
  expect(r.up).toBeGreaterThan(0.8);
  // Shift brings it down until it sits on the ground again
  await page.keyboard.down('ShiftLeft');
  try {
    await page.waitForFunction(() => (window as any).__game.game.hero.vehicle?.phys.flying === false, null, { timeout: 180_000, polling: 100 });
  } finally {
    await page.keyboard.up('ShiftLeft');
  }
  await simWait(page, 1);
  r = (await ride(page))!;
  expect(r.up).toBeGreaterThan(0.9);
  // all that time in the air was never a stunt
  expect(await page.evaluate(() => (window as any).__stunts)).toBe(0);

  // a challenge ring turns it away (the drift yard's, where no traffic can land on it)
  const ring = await page.evaluate(() => (window as any).__game.challenges().find((c: any) => c.id === 'drift'));
  await page.evaluate((c) => (window as any).__game.moveTo(c.start.x, c.start.z), ring);
  await simWait(page, 1.5);
  let s = await state(page);
  expect(s.challenge.phase).toBe('idle');
  expect(s.challenge.prompt).toContain('Not in a boat or an aircraft');

  // a save made in the helicopter never brings it back on a road
  await page.evaluate(() => (window as any).__game.persist('test'));
  s = await state(page);
  expect(s.resume?.vehicle ?? null).not.toBe('kestrel');

  // the touch buttons say what they do in the helicopter
  await page.evaluate(() => (window as any).__game.game.touch.setActive(true));
  await simWait(page, 0.3);
  await expect(page.getByTestId('t-drift')).toHaveText('Up');
  await expect(page.getByTestId('t-boost')).toHaveText('Down');
  await page.evaluate(() => (window as any).__game.exit());
  await page.waitForFunction(() => (window as any).__game.state().hero.state === 'foot', null, { timeout: 120_000 });
  await simWait(page, 0.3);
  await expect(page.getByTestId('t-jump')).toBeVisible();
  expect(errors).toEqual([]);
});

test('up the Notch to the Downs, and the plane takes off, flies and comes back down', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await page.evaluate(() => (window as any).__game.setQuality('low'));
  await play(page);
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.wanted(0);
    g.game.save.settings.wardens = false;
  });

  // the new ground holds her up: through the Notch and out on the Downs
  for (const id of ['notch', 'airfield', 'downs']) {
    const at = await page.evaluate((k) => (window as any).__game.game.world.landmarks[k], id);
    await page.evaluate((p) => (window as any).__game.teleport(p.x, p.z), at);
    await simWait(page, 0.6);
    const s = await state(page);
    console.log(id, 'at', Math.round(at.x), Math.round(at.z), 'feet', (s.hero.y - at.y).toFixed(2));
    expect(s.hero.state).toBe('foot');
    expect(Math.abs(s.hero.y - at.y)).toBeLessThan(2.5);
  }

  // a helicopter on the airfield's pad, and the plane waiting at the end of the runway
  const fleet = await page.evaluate(() =>
    (window as any).__game.game.vehicles
      .filter((v: any) => v.kind === 'kestrel' || v.kind === 'puffin')
      .map((v: any) => ({ kind: v.kind, x: v.phys.pos.x, y: v.phys.pos.y, z: v.phys.pos.z, up: v.phys.up.y })),
  );
  console.log('aircraft', JSON.stringify(fleet.map((v: any) => [v.kind, Math.round(v.x), v.y.toFixed(2), Math.round(v.z)])));
  expect(fleet.filter((v: any) => v.kind === 'kestrel').length).toBe(2);
  expect(fleet.some((v: any) => v.kind === 'kestrel' && v.z < -400)).toBe(true);
  const plane = fleet.find((v: any) => v.kind === 'puffin');
  expect(plane).toBeTruthy();
  expect(plane.up).toBeGreaterThan(0.98);

  // climb in and roll down the runway
  await page.evaluate((p) => (window as any).__game.teleport(p.x - 1, p.z + 3.5), plane);
  await simWait(page, 0.5);
  await page.evaluate(() => (window as any).__game.enterNearest());
  await page.waitForFunction(() => (window as any).__game.state().hero.state === 'driving', null, { timeout: 120_000 });
  let r = (await ride(page))!;
  expect(r.kind).toBe('puffin');
  const runway = r.y;
  await page.keyboard.down('KeyW');
  try {
    await page.waitForFunction(() => (window as any).__game.game.hero.vehicle.phys.forwardSpeed > 28, null, { timeout: 180_000, polling: 100 });
    // still on the ground without Space
    r = (await ride(page))!;
    expect(r.flying).toBe(false);
    expect(r.y - runway).toBeLessThan(0.3);
    // Space: off the ground and climbing
    await holdFor(page, 'Space', 3);
  } finally {
    await page.keyboard.up('KeyW');
  }
  r = (await ride(page))!;
  console.log('plane after 3 s of Space', (r.y - runway).toFixed(1), 'm up at', r.speed.toFixed(1), 'm/s');
  expect(r.flying).toBe(true);
  expect(r.y - runway).toBeGreaterThan(15);
  // hands off: once the climb has run out (a few metres), it flies on level, right way up
  await simWait(page, 1.5);
  const before = (await ride(page))!;
  await simWait(page, 2);
  r = (await ride(page))!;
  console.log('plane hands off: height change', (r.y - before.y).toFixed(1), 'speed', r.speed.toFixed(1));
  expect(Math.abs(r.y - before.y)).toBeLessThan(5);
  expect(r.speed).toBeGreaterThan(25);
  expect(r.up).toBeGreaterThan(0.9);

  // the touch buttons say what they do in the plane
  await page.evaluate(() => (window as any).__game.game.touch.setActive(true));
  await simWait(page, 0.3);
  await expect(page.getByTestId('t-gas')).toHaveText('Faster');
  await expect(page.getByTestId('t-drift')).toHaveText('Up');
  await page.evaluate(() => (window as any).__game.game.touch.setActive(false));

  // a reset in the air puts it down on its wheels, the right way up
  await page.keyboard.press('KeyR');
  await simWait(page, 1.5);
  r = (await ride(page))!;
  console.log('plane after reset: above the ground by', (r.y - r.floor).toFixed(2), 'up', r.up.toFixed(3));
  expect(r.flying).toBe(false);
  expect(r.y - r.floor).toBeLessThan(2);
  expect(r.up).toBeGreaterThan(0.9);
  expect(errors).toEqual([]);
});
