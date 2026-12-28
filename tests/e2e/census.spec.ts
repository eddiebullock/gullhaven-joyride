// Where the draw calls go: one frame's calls counted by object, at each spot
// and for each of four camera directions. Run with PERF=1 (SPOTS and QUALITY
// as for perf.spec.ts). Objects are labelled by their names, or else by their
// place in the scene ("#4.2" is the scene's fifth child's third child);
// "shadow" is the sun's shadow map and "post" the full-screen passes.

import { test } from '@playwright/test';
import { boot, play } from './helpers';

test.skip(!process.env.PERF, 'set PERF=1 to count draw calls');
test.setTimeout(900_000);

const SPOTS = (process.env.SPOTS ?? 'pier,beach').split(',');

test('draw call census', async ({ page }) => {
  await boot(page);
  await play(page);
  await page.evaluate((q) => (window as any).__game.setQuality(q), process.env.QUALITY ?? 'medium');
  for (const spot of SPOTS) {
    await page.evaluate((s) => (window as any).__game.teleportTo(s), spot);
    await page.waitForTimeout(5000);
    const out = await page.evaluate(async () => {
      const api = (window as any).__game;
      const g = api.game;
      const r = g.renderer;
      const frame = () => new Promise((res) => requestAnimationFrame(() => res(null)));
      const label = (object: any): string => {
        const names: string[] = [];
        const path: number[] = [];
        for (let o = object; o && o.parent; o = o.parent) {
          if (o.name) names.unshift(o.name);
          path.unshift(o.parent.children.indexOf(o));
        }
        return names.length ? names.slice(-2).join('/') : `#${path.slice(0, 2).join('.')}`;
      };
      const lines: string[] = [];
      for (let dir = 0; dir < 4; dir++) {
        g.cam.snapBehind((dir * Math.PI) / 2);
        await frame();
        await frame();
        const tally = new Map<string, number>();
        const orig = r.renderBufferDirect;
        r.renderBufferDirect = function (camera: any, scene: any, geometry: any, material: any, object: any, group: any) {
          const pass = !object.parent ? 'post' : camera.isOrthographicCamera ? 'shadow' : 'main';
          const key = `${pass}\t${label(object)}`;
          tally.set(key, (tally.get(key) ?? 0) + 1);
          return orig.call(this, camera, scene, geometry, material, object, group);
        };
        // one whole frame: from just after one animation frame to the next
        await frame();
        tally.clear();
        await frame();
        r.renderBufferDirect = orig;
        const total = [...tally.values()].reduce((a, b) => a + b, 0);
        lines.push(`direction ${dir}: ${total} calls, ${api.state().peds} people about`);
        for (const [k, v] of [...tally.entries()].sort((a, b) => b[1] - a[1])) lines.push(`  ${v}\t${k}`);
      }
      return lines;
    });
    console.log(`${spot}\n${out.join('\n')}`);
  }
});
