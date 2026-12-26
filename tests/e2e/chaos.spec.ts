// Chaos: random play for some game minutes. Every round she is put somewhere
// new (in town, on the Downs, at the airfield, in the sea), often beside a
// random vehicle (a car, a boat, a helicopter or the plane, which she gets
// into) or high in the air, and random gameplay keys are held and tapped:
// drive, fly, bail out, open the parachute, fire every gun, reset, swap guns,
// dance, shove. After each round: no console errors, nothing NaN, her feet
// never far under the ground, and no runaway bodies, vehicles, people or
// memory. CHAOS=1 to run; CHAOS_MIN sets the game minutes (default 5) and
// CHAOS_SEED the dice.

import { expect, test, type Page } from '@playwright/test';
import { boot, play, state, watchErrors } from './helpers';

test.skip(!process.env.CHAOS, 'set CHAOS=1 to run the chaos test');
test.use({ viewport: { width: 640, height: 360 } });
const minutes = Number(process.env.CHAOS_MIN ?? 5);
const ROUND = 15;
test.setTimeout(Math.max(30, minutes * 8) * 60_000);

function dice(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Wait for game time; a shop she wandered into (which pauses the game) is closed again. */
async function simWait(page: Page, seconds: number): Promise<void> {
  const t0 = (await state(page)).simTime as number;
  for (;;) {
    const paused = await page.waitForFunction(
      (t) => {
        const g = (window as any).__game;
        return g.game.loop.paused ? 'paused' : g.state().simTime >= t ? 'done' : false;
      },
      t0 + seconds,
      { timeout: 600_000, polling: 100 },
    );
    if ((await paused.jsonValue()) === 'done') return;
    await page.evaluate(() => (window as any).__game.game.setPaused(false));
  }
}

// gameplay keys only: no menu, map, photo or clock
const HOLD = ['KeyW', 'KeyW', 'KeyW', 'KeyA', 'KeyD', 'KeyS', 'Space', 'Space', 'ShiftLeft', 'KeyC'];
const TAP = ['Space', 'KeyQ', 'KeyQ', 'KeyQ', 'KeyE', 'KeyG', 'KeyR', 'KeyV', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'BracketRight'];
const KINDS = ['kestrel', 'puffin', 'skipjack', 'car', 'car'];

test('chaos', async ({ page }) => {
  const errors = watchErrors(page);
  const rnd = dice(Number(process.env.CHAOS_SEED ?? 7));
  const pick = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)]!;
  await boot(page);
  await page.evaluate((q) => (window as any).__game.setQuality(q), process.env.QUALITY ?? 'low');
  await play(page);
  // every gun, and the money for trouble
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.game.save.shop.guns = ['pea', 'rattler', 'thunderclap', 'longtom', 'grenades', 'rocket'];
    g.setMoney(50_000);
  });
  const rows: Record<string, unknown>[] = [];
  let heap0 = 0;
  const rounds = Math.ceil((minutes * 60) / ROUND);
  for (let r = 0; r < rounds; r++) {
    const roll = rnd();
    const kind = pick(KINDS);
    const spot = { x: -300 + rnd() * 600, z: -680 + rnd() * 1000 };
    const plan = roll < 0.55 ? 'vehicle' : roll < 0.75 ? 'sky' : 'walk';
    const setup = await page.evaluate(
      ({ plan, kind, spot, u, w }) => {
        const api = (window as any).__game;
        const g = api.game;
        if (g.hero.vehicle) api.exit();
        if (plan === 'vehicle') {
          const pool = g.vehicles.filter(
            (v: any) => v.active && !v.wrecked && v.driver !== 'player' && (kind === 'car' ? !v.craft : v.kind === kind),
          );
          const v = pool[Math.floor(u * pool.length)];
          if (v) {
            const p = v.phys.pos;
            const rt = v.phys.right;
            const side = v.spec.body[0] + 1.6;
            api.teleport(p.x + rt.x * side, p.z + rt.z * side);
            return `${plan} ${v.kind}`;
          }
        }
        if (plan === 'sky') {
          g.hero.placeFeet(spot.x, Math.max(0, g.world.heightAt(spot.x, spot.z)) + 50 + w * 60, spot.z);
          return `sky ${spot.x.toFixed(0)},${spot.z.toFixed(0)}`;
        }
        api.teleport(spot.x, spot.z);
        return `walk ${spot.x.toFixed(0)},${spot.z.toFixed(0)}`;
      },
      { plan, kind, spot, u: rnd(), w: rnd() },
    );
    await simWait(page, 0.5);
    let entered = false;
    if (setup.startsWith('vehicle')) {
      entered = await page.evaluate(() => (window as any).__game.enterNearest());
      if (entered) await page.waitForFunction(() => (window as any).__game.state().hero.state === 'driving', null, { timeout: 120_000 }).catch(() => {});
      // aircraft: up and away first, so the keys that follow happen in the air
      if (/kestrel|puffin/.test(setup)) {
        for (const k of ['KeyW', 'Space']) await page.keyboard.down(k);
        await simWait(page, 5);
        for (const k of ['KeyW', 'Space']) await page.keyboard.up(k);
      }
    }
    // a round of random keys: one held (sometimes two), taps in between, and now and then F (out, or in)
    const t0 = (await state(page)).simTime as number;
    let samples = 0;
    let riding = 0;
    for (;;) {
      const now = await state(page);
      if ((now.simTime as number) - t0 >= ROUND) break;
      samples++;
      if (now.hero.state === 'driving') riding++;
      const held = [pick(HOLD)];
      if (rnd() < 0.4) held.push(pick(HOLD));
      for (const k of held) await page.keyboard.down(k);
      try {
        await simWait(page, 0.3 + rnd() * 2.2);
        if (rnd() < 0.5) await page.keyboard.press(rnd() < 0.12 ? 'KeyF' : pick(TAP));
      } finally {
        for (const k of held) await page.keyboard.up(k);
      }
    }
    const s = await state(page);
    const ground = await page.evaluate(() => {
      const g = (window as any).__game.game;
      const h = g.hero;
      const feet = h.pos.y - h.footOffset;
      const land = g.world.heightAt(h.pos.x, h.pos.z);
      const sea = g.world.seaLevel ?? -1e9;
      return { under: land > sea ? land - feet : 0, x: h.pos.x, z: h.pos.z };
    });
    if (r === 2) heap0 = s.heap;
    const row = {
      round: r + 1,
      setup: setup + (setup.startsWith('vehicle') ? (entered ? ' (in)' : ' (missed)') : ''),
      riding: samples ? +(riding / samples).toFixed(2) : 0,
      hero: s.hero.state + (s.hero.chute ? '+chute' : ''),
      ride: s.vehicle?.kind ?? '-',
      challenge: s.challenge.phase === 'idle' ? '-' : s.challenge.id,
      heat: s.heat,
      vehicles: s.activeVehicles,
      peds: s.peds,
      bodies: s.bodies,
      calls: s.drawCalls,
      tris: Math.round(s.triangles / 1000),
      heapMB: Math.round(s.heap / 1e6),
      under: +ground.under.toFixed(1),
    };
    rows.push(row);
    console.log(JSON.stringify(row));
    expect(s.nan, 'nothing NaN').toBe(false);
    expect(ground.under, `her feet under the ground at ${ground.x.toFixed(0)}, ${ground.z.toFixed(0)}`).toBeLessThan(3);
    expect(s.activeVehicles).toBeLessThan(45);
    expect(s.peds).toBeLessThan(55);
    expect(s.bodies).toBeLessThan(1600);
    expect(errors).toEqual([]);
  }
  console.table(rows);
  const last = await state(page);
  if (heap0 > 0) {
    const growth = (last.heap - heap0) / 1e6;
    console.log({ heapGrowthMB: growth.toFixed(1) });
    expect(growth).toBeLessThan(100);
  }
});
