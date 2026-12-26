import { expect, type Page } from '@playwright/test';

/** Collect console errors and page errors; returns the list (live). */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
}

export async function boot(page: Page, query = ''): Promise<void> {
  await page.goto(`./?debug=1${query ? '&' + query : ''}`);
  await expect(page.getByTestId('play')).toBeVisible({ timeout: 120_000 });
}

export async function play(page: Page): Promise<void> {
  await page.getByTestId('play').click();
  await page.waitForFunction(() => (window as any).__game?.state().playing === true);
}

export function state(page: Page): Promise<any> {
  return page.evaluate(() => (window as any).__game.state());
}

export async function hold(page: Page, key: string, ms: number): Promise<void> {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
}

/**
 * Hold a key until the game has simulated `simSeconds` (software rendering in
 * CI can run far below real time, so wall-clock waits are not enough).
 */
export async function holdSim(page: Page, key: string, simSeconds: number, timeoutMs = 60_000): Promise<void> {
  const t0 = await page.evaluate(() => (window as any).__game.state().simTime as number);
  await page.keyboard.down(key);
  try {
    await page.waitForFunction((t) => (window as any).__game.state().simTime >= t, t0 + simSeconds, { timeout: timeoutMs, polling: 50 });
  } finally {
    await page.keyboard.up(key);
  }
}

/**
 * Cash paid so far for the levels she has reached. Levels pay too, so a test
 * that checks what something paid takes this off both sides.
 */
export function levelCash(page: Page): Promise<number> {
  return page.evaluate(() => {
    const { level, stars } = (window as any).__game.game.rank.info;
    let cash = 0;
    for (let l = 2; l <= level; l++) cash += 100 * l;
    return cash + 5000 * stars;
  });
}
