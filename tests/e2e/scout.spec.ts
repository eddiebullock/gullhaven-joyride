// Scout, her second dog, in the real game: with her from the start on her
// right, off exploring when his time is up (and a toast says so), and back up
// her path to find her when he has been away long enough (another toast).
// Fails on any console error.

import { expect, test, type Page } from '@playwright/test';
import { boot, play, state, watchErrors } from './helpers';

test.setTimeout(600_000);

async function simWait(page: Page, seconds: number): Promise<void> {
  const t0 = (await state(page)).simTime as number;
  await page.waitForFunction((t) => (window as any).__game.state().simTime >= t, t0 + seconds, { timeout: 180_000, polling: 100 });
}

async function holdFor(page: Page, key: string, seconds: number): Promise<void> {
  await page.keyboard.down(key);
  try {
    await simWait(page, seconds);
  } finally {
    await page.keyboard.up(key);
  }
}

const scout = (page: Page) =>
  page.evaluate(() => {
    const g = (window as any).__game.game;
    const d = g.scout;
    const h = g.hero;
    // which side of her he is on: positive is her left
    const left = (d.pos.x - h.pos.x) * Math.cos(h.facing) - (d.pos.z - h.pos.z) * Math.sin(h.facing);
    return { free: d.free as string, visible: d.root.visible as boolean, gap: Math.hypot(d.pos.x - h.pos.x, d.pos.z - h.pos.z), left, above: d.pos.y - g.world.heightAt(d.pos.x, d.pos.z) };
  });

test('Scout comes and goes', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  // every toast, however briefly it shows
  await page.evaluate(() => {
    const w = window as any;
    w.__toasts = [];
    new MutationObserver((list) => {
      for (const m of list) for (const n of m.addedNodes) if (n instanceof HTMLElement && n.classList.contains('toast')) w.__toasts.push(n.textContent);
    }).observe(document.body, { childList: true, subtree: true });
  });
  await play(page);
  await simWait(page, 0.5);
  await holdFor(page, 'KeyW', 1.5);
  await simWait(page, 2);
  let d = await scout(page);
  console.log('at the start', JSON.stringify(d));
  expect(d.free).toBe('with');
  expect(d.visible).toBe(true);
  expect(d.gap).toBeLessThan(4);
  // on her right; Biscuit has her left
  expect(d.left).toBeLessThan(0);

  // his time is up: as she runs on, he slips off back the way they came
  await page.evaluate(() => ((window as any).__game.game.scout.freeT = 0));
  await holdFor(page, 'KeyW', 3.5);
  await simWait(page, 1);
  d = await scout(page);
  console.log('after she ran on', JSON.stringify(d));
  expect(d.free).toBe('about');
  expect(d.gap).toBeGreaterThan(15);

  // and when he has been away long enough, he comes up her path to find her
  await page.evaluate(() => ((window as any).__game.game.scout.freeT = 0));
  await simWait(page, 0.2);
  d = await scout(page);
  console.log('turning up', JSON.stringify(d));
  expect(['back', 'with']).toContain(d.free);
  // he moves on rendered frames, which software rendering makes few and far
  // between, so wait for him rather than for a fixed stretch of game time
  await page.waitForFunction(() => (window as any).__game.game.scout.free === 'with', null, { timeout: 180_000, polling: 100 });
  await simWait(page, 1);
  d = await scout(page);
  console.log('back with her', JSON.stringify(d));
  expect(d.free).toBe('with');
  expect(d.gap).toBeLessThan(4);
  expect(d.above).toBeGreaterThan(-0.5);

  const toasts = (await page.evaluate(() => (window as any).__toasts)) as string[];
  console.log('toasts', JSON.stringify(toasts));
  expect(toasts.some((t) => /Scout has gone off exploring/.test(t))).toBe(true);
  expect(toasts.some((t) => /Scout is back/.test(t))).toBe(true);
  expect(errors).toEqual([]);
});
