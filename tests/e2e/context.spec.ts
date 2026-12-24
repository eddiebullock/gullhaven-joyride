// Losing the graphics context, which phones do to background tabs and under
// memory pressure: the game saves and pauses, carries on drawing once the
// context comes back, and offers a reload (with progress saved) if it never
// does. Fails on any console error.

import { expect, test, type Page } from '@playwright/test';
import { boot, play, state, watchErrors } from './helpers';

test.setTimeout(240_000);

function lose(page: Page, restore: boolean): Promise<void> {
  return page.evaluate((restore) => {
    const canvas = (window as any).__game.game.renderer.domElement as HTMLCanvasElement;
    const gl = canvas.getContext('webgl2')!;
    const ext = gl.getExtension('WEBGL_lose_context')!;
    ext.loseContext();
    if (restore) setTimeout(() => ext.restoreContext(), 600);
  }, restore);
}

test('survives losing the graphics context', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await page.evaluate(() => (window as any).__game.setQuality('low'));
  await play(page);
  const before = (await state(page)).savedAt as number;

  await lose(page, true);
  await page.waitForFunction(() => (window as any).__game.state().paused === true, null, { timeout: 20_000 });
  expect((await state(page)).savedAt).toBeGreaterThanOrEqual(before);
  // back: resume and the world draws again
  await page.waitForFunction(() => !(window as any).__game.game.renderer.getContext().isContextLost(), null, { timeout: 20_000 });
  await page.getByTestId('resume').click();
  const f0 = (await state(page)).simTime as number;
  await page.waitForFunction((t) => (window as any).__game.state().simTime > t + 1, f0, { timeout: 60_000 });
  const s = await state(page);
  expect(s.drawCalls).toBeGreaterThan(10);
  expect(s.nan).toBe(false);
  await expect(page.getByTestId('context-lost')).toHaveCount(0);

  // gone for good: a reload card, and the reload brings her back
  await lose(page, false);
  await expect(page.getByTestId('context-lost')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('context-lost').getByText('Reload').click();
  await expect(page.getByTestId('play')).toBeVisible({ timeout: 120_000 });
  console.log('errors:', errors);
  expect(errors).toEqual([]);
});
