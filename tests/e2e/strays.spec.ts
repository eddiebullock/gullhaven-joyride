// The strays, end to end: all twenty-five are at home on real floors (not in
// a wall or the sea); she strokes a cat and pets a dog with E, which makes two
// friends for 50 XP each; the dog tags along when she runs off across Gull
// Park; and a car
// driven straight at a dog never touches it. Fails on any console error.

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

const prompt = (page: Page) => page.evaluate(() => (document.querySelector('.prompt') as HTMLElement | null)?.textContent ?? '');

/**
 * Hold a stray still where it is (sitting, not about to wander or go off to
 * sniff Biscuit), then stand her a metre south of it, facing it.
 */
async function meet(page: Page, kind: 'cat' | 'dog', haunt: string): Promise<{ id: number; x: number; y: number; z: number }> {
  const s = await page.evaluate(
    ([kind, haunt]) => {
      const g = (window as any).__game.game;
      const s = g.strays.all.find((o: any) => o.kind === kind && o.haunt.name === haunt);
      s.pos.copy(s.home);
      s.vel.set(0, 0, 0);
      s.state = 'sit';
      s.t = 0;
      s.dur = 999;
      s.cool = 0;
      s.sniffCool = 999;
      g.hero.placeFeet(s.pos.x, s.pos.y + 0.05, s.pos.z - 1);
      g.hero.facing = 0;
      g.dog.heel();
      return { id: s.id, x: s.pos.x, y: s.pos.y, z: s.pos.z };
    },
    [kind, haunt],
  );
  await simWait(page, 0.4);
  await page.evaluate(() => {
    const g = (window as any).__game.game;
    g.cam.snapBehind(0);
  });
  await simWait(page, 0.3);
  return s;
}

const xp = (page: Page) => page.evaluate(() => (window as any).__game.game.save.xp as number);
const strayState = (page: Page, id: number) => page.evaluate((id) => (window as any).__game.game.strays.all.find((s: any) => s.id === id).state as string, id);

test('strays: at home, petted, a friend that tags along, and out of the way of a car', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await page.evaluate(() => (window as any).__game.setQuality('low'));
  await play(page);

  // ---- every one at home, standing on a real floor ----------------------------
  const all = await page.evaluate(() => {
    const g = (window as any).__game.game;
    return g.strays.all.map((s: any) => ({
      id: s.id,
      kind: s.kind,
      haunt: s.haunt.name,
      off: Math.hypot(s.pos.x - s.haunt.x, s.pos.z - s.haunt.z) - s.haunt.r,
      y: s.pos.y,
      // a ray from just above it: inside a wall it would start in the wall
      floor: g.physics.groundHeight(s.home.x, s.home.z, s.home.y + 0.6),
      homeY: s.home.y,
    }));
  });
  console.log('strays:', all.length, [...new Set(all.map((s: any) => s.haunt))].length, 'haunts');
  expect(all.length).toBe(25);
  for (const s of all) {
    expect(s.off, `${s.kind} ${s.id} at ${s.haunt}`).toBeLessThan(3);
    expect(Math.abs(s.floor - s.homeY), `${s.kind} ${s.id} at ${s.haunt}`).toBeLessThan(0.3);
    expect(s.homeY, `${s.kind} ${s.id} at ${s.haunt}`).toBeGreaterThan(0.1);
  }

  // ---- a cat at the Old Market -------------------------------------------------
  const x0 = await xp(page);
  const cat = await meet(page, 'cat', 'the Old Market');
  expect(await prompt(page)).toMatch(/Stroke the \w+ cat/);
  expect((await state(page)).straysDrawn).toBeGreaterThan(0);
  await page.keyboard.press('KeyE');
  await simWait(page, 0.6);
  expect(await strayState(page, cat.id)).toBe('petted');
  expect(await page.evaluate(() => (window as any).__game.game.hero.petting)).toBeGreaterThan(0);
  await shot(page, 'strays-cat');
  let s = await state(page);
  expect(s.friends).toBe(1);
  expect((await xp(page)) - x0).toBeGreaterThanOrEqual(50);
  await simWait(page, 2);
  // now it goes by its name
  await page.evaluate(([x, y, z]) => (window as any).__game.game.hero.placeFeet(x, y + 0.05, z - 1), [cat.x, cat.y, cat.z]);
  await simWait(page, 0.3);
  console.log('cat prompt:', await prompt(page));

  // ---- a dog in Gull Park, which then tags along across the grass ------------------
  const dog = await meet(page, 'dog', 'Gull Park');
  expect(await prompt(page)).toMatch(/Pet the \w+ dog/);
  await page.keyboard.press('KeyE');
  await simWait(page, 2.6);
  expect(await strayState(page, dog.id)).toBe('follow');
  s = await state(page);
  expect(s.friends).toBe(2);
  // east along the park
  await page.evaluate(() => (window as any).__game.game.cam.snapBehind(Math.PI / 2));
  await page.keyboard.down('KeyW');
  await simWait(page, 2.5);
  await page.keyboard.up('KeyW');
  await simWait(page, 1.2);
  const tag = await page.evaluate((id) => {
    const g = (window as any).__game.game;
    const d = g.strays.all.find((o: any) => o.id === id);
    const h = g.hero.pos;
    return { state: d.state, dist: Math.hypot(d.pos.x - h.x, d.pos.z - h.z), ran: Math.hypot(h.x - d.home.x, h.z - d.home.z) };
  }, dog.id);
  console.log('tagging along:', JSON.stringify(tag));
  expect(tag.ran).toBeGreaterThan(12);
  expect(tag.state).toBe('follow');
  expect(tag.dist).toBeLessThan(5);
  await shot(page, 'strays-follow');

  // ---- a car straight at the airfield dog ----------------------------------------
  const target = await page.evaluate(() => {
    const g = (window as any).__game.game;
    const s = g.strays.all.find((o: any) => o.haunt.name === 'the airfield');
    s.pos.copy(s.home);
    s.vel.set(0, 0, 0);
    s.state = 'sit';
    s.t = 0;
    s.dur = 999;
    return { id: s.id, x: s.pos.x, y: s.pos.y, z: s.pos.z };
  });
  // beside where the car will be, well inside the reach for getting in
  await page.evaluate(([x, z]) => (window as any).__game.teleport(x - 2.4, z - 30), [target.x, target.z]);
  await simWait(page, 0.3);
  await page.evaluate(([x, z]) => {
    const g = (window as any).__game;
    const id = g.spawn('swift');
    const v = g.game.vehicles.find((o: any) => o.id === id);
    const y = g.game.physics.groundHeight(x, z - 30, 200) ?? 0;
    v.place(x, y + 0.6, z - 30, 0);
  }, [target.x, target.z]);
  await simWait(page, 0.3);
  expect(await page.evaluate(() => (window as any).__game.enterNearest())).toBe(true);
  await page.waitForFunction(() => (window as any).__game.state().hero.state === 'driving', null, { timeout: 180_000 });
  await page.evaluate(([x, z]) => {
    const g = (window as any).__game.game;
    const y = g.physics.groundHeight(x, z - 30, 200) ?? 0;
    g.hero.vehicle.place(x, y + 0.6, z - 30, 0);
    g.cam.snapBehind(0);
    // every frame: is the dog inside the car's outline?
    const w = window as any;
    w.__under = 0;
    w.__closest = 99;
    const v = g.hero.vehicle;
    const tick = () => {
      const d = g.strays.all.find((o: any) => o.haunt.name === 'the airfield');
      const p = v.phys.pos;
      const f = v.phys.fwd;
      const fl = Math.hypot(f.x, f.z) || 1;
      const dx = d.pos.x - p.x;
      const dz = d.pos.z - p.z;
      const along = (dx * f.x + dz * f.z) / fl;
      const side = Math.abs(dx * f.z - dz * f.x) / fl;
      if (Math.abs(along) < v.spec.body[2] && side < v.spec.body[0] && d.pos.y < p.y + 0.6) w.__under++;
      w.__closest = Math.min(w.__closest, Math.hypot(dx, dz));
      if (w.__tick) requestAnimationFrame(tick);
    };
    w.__tick = true;
    requestAnimationFrame(tick);
  }, [target.x, target.z]);
  await simWait(page, 0.4);
  await page.keyboard.down('KeyW');
  await page.waitForFunction((z) => (window as any).__game.state().vehicle.z > z + 12, target.z, { timeout: 240_000, polling: 100 });
  await page.keyboard.up('KeyW');
  const run = await page.evaluate((id) => {
    const w = window as any;
    w.__tick = false;
    const g = w.__game.game;
    const d = g.strays.all.find((o: any) => o.id === id);
    return { under: w.__under, closest: w.__closest, moved: Math.hypot(d.pos.x - d.home.x, d.pos.z - d.home.z), speed: g.hero.vehicle.phys.speed };
  }, target.id);
  console.log('car run:', JSON.stringify(run));
  expect(run.under).toBe(0);
  expect(run.moved).toBeGreaterThan(1);

  expect(errors).toEqual([]);
});
