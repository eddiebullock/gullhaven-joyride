// Close-ups of Smal for checking the rig and animations.
// Run with: SHOTS=1 npx playwright test hero

import { test } from '@playwright/test';
import { boot, holdSim, play, watchErrors } from './helpers';

const dir = 'screenshots/latest';
test.skip(!process.env.SHOTS, 'set SHOTS=1 to take screenshots');
test.setTimeout(300_000);

test('hero close-ups', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await page.evaluate(() => (window as any).__game.setQuality('high'));
  await play(page);
  const g = () => (window as any).__game;
  await page.evaluate(() => (window as any).__game.pauseTime(true));
  // stand on the promenade, face the camera
  const at = await page.evaluate(() => {
    const api = (window as any).__game;
    api.teleport(10, 184);
    api.game.hero.facing = Math.PI / 2;
    const h = api.game.hero.pos;
    return { x: h.x, y: h.y, z: h.z };
  });
  void g;
  await page.waitForTimeout(1200);
  const cam = async (dx: number, dy: number, dz: number, ly = 0.1) =>
    page.evaluate(
      ([p, l]) => (window as any).__game.camera(p, l),
      [
        [at.x + dx, at.y + dy, at.z + dz],
        [at.x, at.y + ly, at.z],
      ],
    );
  await cam(2.6, 0.4, 0.4);
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${dir}/hero-front.png` });
  await cam(0.3, 0.6, 2.6);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${dir}/hero-side.png` });
  await cam(-2.4, 0.8, -0.6, 0.3);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${dir}/hero-back.png` });
  await page.evaluate(() => (window as any).__game.camera(null));
  await page.keyboard.down('KeyW');
  await page.keyboard.down('ShiftLeft');
  await holdSim(page, 'KeyD', 0.6);
  await page.screenshot({ path: `${dir}/hero-run.png` });
  await page.keyboard.press('Space');
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${dir}/hero-jump.png` });
  await page.keyboard.up('ShiftLeft');
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(800);
  await page.keyboard.down('KeyG');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${dir}/hero-dance.png` });
  await page.keyboard.up('KeyG');
  console.log('errors:', errors);
});
