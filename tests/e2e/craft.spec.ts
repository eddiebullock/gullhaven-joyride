// Boats and the helicopter, end to end: three speedboats float at their
// moorings and one helicopter waits on its pad; she swims out to a boat,
// drives it, resets it (it stays on the water) and swims away; she flies the
// helicopter up, along and back down, which is never scored as a stunt, and
// it cannot start a challenge or come back on a road after a reload. Fails on
// any console error.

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

  // a challenge ring turns it away
  const trap = await page.evaluate(() => (window as any).__game.challenges().find((c: any) => c.id === 'speed-trap'));
  await page.evaluate((c) => (window as any).__game.moveTo(c.start.x, c.start.z), trap);
  await simWait(page, 1.5);
  let s = await state(page);
  expect(s.challenge.phase).toBe('idle');
  expect(s.challenge.prompt).toContain('Not in a boat or a helicopter');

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
