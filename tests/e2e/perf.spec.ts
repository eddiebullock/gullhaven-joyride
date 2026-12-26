// Render budget check: draw calls and triangles at busy spots on each
// quality tier. Run with PERF=1 (slow under software rendering).

import { expect, test, type Page } from '@playwright/test';
import { boot, play, state } from './helpers';

test.skip(!process.env.PERF, 'set PERF=1 to measure the render budget');
test.setTimeout(600_000);

async function simWait(page: Page, seconds: number): Promise<void> {
  const t0 = (await state(page)).simTime as number;
  await page.waitForFunction((t) => (window as any).__game.state().simTime >= t, t0 + seconds, { timeout: 120_000, polling: 100 });
}

const SPOTS = (process.env.SPOTS ?? 'spawn,market,front,pier,docks,steps,lighthouse,notch,airfield,runway,downs,highwater,waterfront,highBridge,camp').split(',');

test('render budget', async ({ page }) => {
  await boot(page);
  await play(page);
  const rows: Record<string, unknown>[] = [];
  for (const q of (process.env.QUALITY ?? 'low,medium,high').split(',')) {
    await page.evaluate((q) => (window as any).__game.setQuality(q), q);
    for (const spot of SPOTS) {
      await page.evaluate((s) => {
        const api = (window as any).__game;
        api.teleportTo(s);
      }, spot);
      await simWait(page, 2.5);
      let calls = 0;
      let tris = 0;
      for (let i = 0; i < 4; i++) {
        // turn the camera round to catch the worst view
        await page.evaluate((i) => {
          const g = (window as any).__game.game;
          g.cam.snapBehind((i * Math.PI) / 2);
        }, i);
        await simWait(page, 0.3);
        const s = await state(page);
        calls = Math.max(calls, s.drawCalls);
        tris = Math.max(tris, s.triangles);
      }
      const s = await state(page);
      rows.push({ q, spot, calls, tris, traffic: s.traffic, peds: s.peds, vehicles: s.activeVehicles });
    }
  }
  console.table(rows);
  const worst = rows.reduce((m, r) => Math.max(m, r.calls as number), 0);
  const worstTris = rows.reduce((m, r) => Math.max(m, r.tris as number), 0);
  console.log({ worst, worstTris });
  expect(worst).toBeLessThan(260);
});
