// The coach, end to end: the key bar shows at the start, H puts it away and
// brings it back, keys that do nothing bring it back by themselves, a long
// swim brings a tip about the shore and R takes her there, and on a phone the
// ? button does what H does. Fails on any console error.

import { devices, expect, test, type Page } from '@playwright/test';
import { boot, play, state, watchErrors } from './helpers';

test.setTimeout(300_000);

async function simWait(page: Page, seconds: number): Promise<void> {
  const t0 = (await state(page)).simTime as number;
  await page.waitForFunction((t) => (window as any).__game.state().simTime >= t, t0 + seconds, { timeout: 120_000, polling: 100 });
}

/** The key bar is up (not hidden, not fading out). */
const keysUp = (page: Page) =>
  page.evaluate(() => {
    const e = document.querySelector('.hints') as HTMLElement;
    return e.style.display !== 'none' && !e.classList.contains('gone');
  });

const prompt = (page: Page) => page.evaluate(() => (document.querySelector('.prompt') as HTMLElement | null)?.textContent ?? '');

test('coach: H shows the keys, stray keys bring them back, a long swim gets a tip', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await play(page);
  await simWait(page, 0.5);
  expect(await keysUp(page)).toBe(true);

  // H puts the bar away, H again brings it back
  await page.keyboard.press('KeyH');
  await simWait(page, 0.3);
  expect(await keysUp(page)).toBe(false);
  await page.keyboard.press('KeyH');
  await simWait(page, 0.3);
  expect(await keysUp(page)).toBe(true);
  await page.keyboard.press('KeyH');
  await simWait(page, 0.3);
  expect(await keysUp(page)).toBe(false);

  // three keys that do nothing, quickly: the bar comes back by itself
  for (const k of ['KeyJ', 'KeyK', 'KeyU']) await page.keyboard.press(k);
  await simWait(page, 0.3);
  expect(await keysUp(page)).toBe(true);

  // out at sea: after a while, a tip about getting back to land
  const sea = await page.evaluate(() => {
    const g = (window as any).__game.game;
    const lvl = g.world.seaLevel as number;
    for (let r = 600; r < 3000; r += 40) {
      for (let a = 0; a < 6.28; a += 0.3) {
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        if (g.world.heightAt(x, z) < lvl - 6) return { x, z, y: lvl };
      }
    }
    return null;
  });
  expect(sea).not.toBeNull();
  // at the surface, treading water (dropped from above she would sink and be fished out)
  await page.evaluate((p) => (window as any).__game.game.hero.placeFeet(p.x, p.y - 1, p.z), sea!);
  await page.waitForFunction(() => (window as any).__game.game.hero.swimming === true, null, { timeout: 60_000 });
  // the coach counts frame time, which in software rendering runs slower than game time
  await page.waitForFunction(() => (document.querySelector('.prompt') as HTMLElement).textContent!.includes('shore'), null, { timeout: 120_000, polling: 100 });
  console.log('swim tip:', await prompt(page));
  // R: back on dry land
  await page.keyboard.press('KeyR');
  await simWait(page, 0.5);
  expect(await page.evaluate(() => (window as any).__game.game.hero.swimming)).toBe(false);

  expect(errors).toEqual([]);
});

const { defaultBrowserType: _browser, ...phone } = devices['iPhone 13 landscape'];

test.describe('phone', () => {
  test.use({ ...phone });

  test('coach: the ? button shows and hides the keys', async ({ page }) => {
    const errors = watchErrors(page);
    await boot(page);
    await page.getByTestId('play').tap();
    await page.waitForFunction(() => (window as any).__game?.state().playing === true);
    await simWait(page, 0.5);
    const help = page.getByTestId('t-help');
    await expect(help).toBeVisible();
    expect(await keysUp(page)).toBe(true);
    await help.tap();
    await simWait(page, 0.3);
    expect(await keysUp(page)).toBe(false);
    await help.tap();
    await simWait(page, 0.3);
    expect(await keysUp(page)).toBe(true);
    expect(errors).toEqual([]);
  });
});
