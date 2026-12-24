// Smashables and stunts: drive into a bin and a street lamp and the smash
// count goes up; launch off the Yard Leap and the jump is scored. Nothing
// throws or goes NaN. Screenshots with SHOTS=1.

import { expect, test, type Page } from '@playwright/test';
import { boot, holdSim, play, state, watchErrors } from './helpers';

const dir = 'screenshots/latest';
test.setTimeout(420_000);

async function simWait(page: Page, seconds: number): Promise<void> {
  const t0 = (await state(page)).simTime as number;
  await page.waitForFunction((t) => (window as any).__game.state().simTime >= t, t0 + seconds, { timeout: 120_000, polling: 100 });
}

async function shot(page: Page, name: string): Promise<void> {
  if (process.env.SHOTS) await page.screenshot({ path: `${dir}/${name}.png` });
}

/** Put her in a fresh car `back` metres short of a target, aimed straight at it. */
async function lineUp(page: Page, kind: string, target: 'bin' | 'lamp' | { x: number; z: number; yaw: number }, back: number): Promise<void> {
  if ((await state(page)).hero.state === 'driving') {
    await page.evaluate(() => (window as any).__game.exit());
    await simWait(page, 1.5);
  }
  const ok = await page.evaluate(
    ({ kind, target, back }) => {
      const api = (window as any).__game;
      const g = api.game;
      let tx: number;
      let tz: number;
      let yaw: number;
      let sx: number;
      let sz: number;
      if (typeof target === 'object') {
        tx = target.x;
        tz = target.z;
        yaw = target.yaw;
        sx = tx - Math.sin(yaw) * back;
        sz = tz - Math.cos(yaw) * back;
      } else {
        // a bin near the market or a lamp on the front, approached from the road
        const m = g.world.landmarks[target === 'bin' ? 'market' : 'front'];
        let pts: { x: number; z: number }[];
        if (target === 'bin') {
          pts = (g.world.props as any).props.filter((p: any) => p.kind === 'bin').map((p: any) => ({ x: p.home.x, z: p.home.z }));
        } else {
          pts = g.world.features.streetLamps.map((l: any) => ({ x: l.base.x, z: l.base.z }));
        }
        pts.sort((a, b) => Math.hypot(a.x - m.x, a.z - m.z) - Math.hypot(b.x - m.x, b.z - m.z));
        let found = false;
        for (const p of pts.slice(0, 20)) {
          const road = g.world.roads.nearestPose(p.x, p.z);
          if (!road) continue;
          const fx = Math.sin(road.yaw);
          const fz = Math.cos(road.yaw);
          // come along the road from behind, at a shallow angle
          sx = road.x - fx * back;
          sz = road.z - fz * back;
          if (Math.hypot(sx - p.x, sz - p.z) < back * 0.7) {
            sx = road.x + fx * back;
            sz = road.z + fz * back;
          }
          tx = p.x;
          tz = p.z;
          yaw = Math.atan2(tx - sx, tz - sz);
          found = true;
          break;
        }
        if (!found) return false;
      }
      const sy = g.physics.groundHeight(sx!, sz!, 80) ?? g.world.heightAt(sx!, sz!);
      const v = g.spawnVehicle(kind, sx!, sy + 0.3, sz!, yaw!);
      const f = v.phys.fwd;
      api.teleport(sx! - Math.cos(yaw!) * 2.6, sz! + Math.sin(yaw!) * 2.6);
      (window as any).__lineUp = { id: v.id, f: [f.x, f.z] };
      return true;
    },
    { kind, target, back },
  );
  expect(ok).toBe(true);
  await simWait(page, 0.5);
  await page.evaluate(() => (window as any).__game.enterNearest());
  await simWait(page, 1.2);
}

test('smash props and score a jump', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await page.evaluate((q) => (window as any).__game.setQuality(q), process.env.QUALITY ?? 'low');
  await play(page);
  await page.evaluate(() => {
    const api = (window as any).__game;
    api.pauseTime(true);
    api.setTime(0.45);
    api.teleportTo('market');
    (window as any).__stunts = [];
    api.game.events.on('stunt:land', (e: unknown) => (window as any).__stunts.push(e));
  });
  await simWait(page, 2);
  const count = await page.evaluate(() => (window as any).__game.game.world.props.count);
  console.log('props:', count);
  expect(count).toBeGreaterThan(40);

  const before = (await state(page)).smashed as number;
  await lineUp(page, 'brannigan', 'bin', 16);
  await holdSim(page, 'KeyW', 3, 120_000);
  await shot(page, 'props-bin');
  let s = await state(page);
  console.log('after bin:', { smashed: s.smashed, hero: s.hero.state });
  expect(s.smashed).toBeGreaterThan(before);

  await lineUp(page, 'swift', 'lamp', 28);
  await holdSim(page, 'KeyW', 3.5, 120_000);
  await simWait(page, 0.6);
  await shot(page, 'props-lamp');
  s = await state(page);
  const lamps = await page.evaluate(() => (window as any).__game.game.world.props.broken.size);
  console.log('after lamp:', { smashed: s.smashed, lamps, speed: s.vehicle?.speed });
  expect(lamps).toBeGreaterThan(0);

  // the Yard Leap: centre (250, 20), lip facing west, run-up from the dock edge
  await lineUp(page, 'swift', { x: 250, z: 20, yaw: -Math.PI / 2 }, 25);
  await page.evaluate(() => {
    const w = window as any;
    w.__slowmo = 0;
    w.__slowTimer = setInterval(() => {
      if (w.__game.game.loop.timeScale < 1) w.__slowmo++;
    }, 50);
  });
  await page.keyboard.down('ShiftLeft');
  await holdSim(page, 'KeyW', 4, 180_000);
  await page.keyboard.up('ShiftLeft');
  await simWait(page, 2);
  await shot(page, 'props-jump');
  const stunts = await page.evaluate(() => (window as any).__stunts);
  const slowmo = await page.evaluate(() => (clearInterval((window as any).__slowTimer), (window as any).__slowmo));
  s = await state(page);
  console.log('stunts:', stunts, { slowmo, money: s.money, nan: s.nan });
  expect(stunts.length).toBeGreaterThan(0);
  expect(s.money).toBeGreaterThan(0);

  expect(s.nan).toBe(false);
  console.log('errors:', errors);
  expect(errors).toEqual([]);
});

test('gulls perch, scatter and get clipped', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await page.evaluate((q) => (window as any).__game.setQuality(q), process.env.QUALITY ?? 'low');
  await play(page);
  await page.evaluate(() => {
    const api = (window as any).__game;
    api.pauseTime(true);
    api.setTime(0.42);
    api.teleportTo('front');
    (window as any).__gullHits = 0;
    const G = api.game.life.gulls;
    const orig = G.onHit;
    G.onHit = (...a: unknown[]) => {
      (window as any).__gullHits++;
      orig(...a);
    };
  });
  await simWait(page, 1.5);
  let s = await state(page);
  console.log('gulls:', { count: s.gulls, flying: s.gullsFlying });
  expect(s.gulls).toBeGreaterThan(40);

  // a close look at the nearest perched gull
  const near = await page.evaluate(() => {
    const api = (window as any).__game;
    const g = api.game;
    const h = g.hero.pos;
    let best: any = null;
    for (const b of g.life.gulls.all) {
      if (b.state !== 'perch' || b.floating) continue;
      const d = Math.hypot(b.pos.x - h.x, b.pos.z - h.z);
      if (!best || d < best.d) best = { d, x: b.pos.x, y: b.pos.y, z: b.pos.z };
    }
    if (best) api.camera([best.x + 1.6, best.y + 0.7, best.z + 1.6], [best.x, best.y + 0.2, best.z]);
    return best;
  });
  expect(near).not.toBeNull();
  await simWait(page, 0.3);
  await shot(page, 'gulls-perched');
  await page.evaluate(() => (window as any).__game.camera(null));

  // run at them: they take off
  await page.evaluate((p) => {
    const api = (window as any).__game;
    api.teleport(p.x - 9, p.z);
    api.game.hero.facing = Math.PI / 2;
    api.game.cam.snapBehind(Math.PI / 2);
  }, near);
  await simWait(page, 0.5);
  const before = (await state(page)).gullsFlying as number;
  await page.keyboard.down('ShiftLeft');
  await holdSim(page, 'KeyW', 1.5, 60_000);
  await page.keyboard.up('ShiftLeft');
  await simWait(page, 0.8);
  s = await state(page);
  console.log('after run:', { before, flying: s.gullsFlying });
  expect(s.gullsFlying).toBeGreaterThan(before);
  await page.evaluate((p) => (window as any).__game.camera([p.x - 6, p.y + 1.5, p.z - 6], [p.x, p.y + 6, p.z]), near);
  await simWait(page, 0.4);
  await shot(page, 'gulls-flying');
  await page.evaluate(() => (window as any).__game.camera(null));

  // fast through a flock on the beach, from the road
  await simWait(page, 1);
  const hitsBefore = await page.evaluate(() => (window as any).__gullHits);
  const flockAt = await page.evaluate(() => {
    const g = (window as any).__game.game;
    // always the same flock on the front (its gulls are put back on the
    // ground below): picking the first one with a gull still perched depended
    // on which had been scattered, so the run-up changed from run to run
    let f: any = null;
    for (const x of g.life.gulls.flocks) if (!f || Math.hypot(x.cx + 40, x.cz - 206) < Math.hypot(f.cx + 40, f.cz - 206)) f = x;
    return f ? { x: f.cx, z: f.cz } : null;
  });
  console.log('flock:', flockAt);
  if (flockAt) {
    const run = await page.evaluate((f) => {
      const g = (window as any).__game.game;
      const road = g.world.roads.nearestPose(f.x, f.z);
      const sx = road.x - Math.sin(road.yaw) * 30;
      const sz = road.z - Math.cos(road.yaw) * 30;
      return { yaw: Math.atan2(f.x - sx, f.z - sz), back: Math.hypot(f.x - sx, f.z - sz) };
    }, flockAt);
    await lineUp(page, 'swift', { x: flockAt.x, z: flockAt.z, yaw: run.yaw }, run.back);
    // a dozy flock right in the way, so the clip is certain
    await page.evaluate(({ f, yaw }) => {
      const g = (window as any).__game.game;
      const flock = g.life.gulls.flocks.find((x: any) => x.cx === f.x && x.cz === f.z);
      flock.gulls.forEach((b: any, i: number) => {
        const d = -4 + i * 1.2;
        b.home.set(f.x + Math.sin(yaw) * d, b.home.y, f.z + Math.cos(yaw) * d);
        b.home.y = g.physics.groundHeight(b.home.x, b.home.z, b.home.y + 5) ?? b.home.y;
        b.pos.copy(b.home);
        b.vel.set(0, 0, 0);
        b.state = 'perch';
        b.floating = false;
        b.nerve = 0;
      });
    }, { f: flockAt, yaw: run.yaw });
    await holdSim(page, 'KeyW', 2.6, 60_000);
    await shot(page, 'gulls-drive');
    await page.keyboard.down('KeyS');
    await simWait(page, 1.5);
    await page.keyboard.up('KeyS');
  }
  s = await state(page);
  const hits = await page.evaluate(() => (window as any).__gullHits);
  console.log('hits:', hits);
  expect(hits).toBeGreaterThan(0);
  expect(s.smashed).toBeGreaterThan(0);
  console.log('end:', { flying: s.gullsFlying, smashed: s.smashed, hits: hitsBefore, nan: s.nan });
  expect(s.nan).toBe(false);
  console.log('errors:', errors);
  expect(errors).toEqual([]);
});
