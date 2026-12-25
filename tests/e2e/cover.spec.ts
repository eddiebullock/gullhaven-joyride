// Stages the scenes for the printed cover (docs/cover) in the real game at
// High quality and saves each as a JPEG. Run with COVER=1 (slow: every shot
// is rendered big in software). ONLY=hero,chase limits it to some shots;
// POSE=cheer,point tries her poses side by side (hero-<pose>.jpg).

import { test, type Page } from '@playwright/test';
import { boot, play, state } from './helpers';

test.skip(!process.env.COVER, 'set COVER=1 to stage the cover shots');
test.setTimeout(3_600_000);

const OUT = 'docs/cover/shots';
const ONLY = (process.env.ONLY ?? '').split(',').filter(Boolean);
const want = (name: string) => !ONLY.length || ONLY.includes(name);

type V3 = [number, number, number];

async function simWait(page: Page, seconds: number): Promise<void> {
  const t0 = (await state(page)).simTime as number;
  await page.waitForFunction((t) => (window as any).__game.state().simTime >= t, t0 + seconds, { timeout: 600_000, polling: 100 });
}

async function frames(page: Page, n = 4): Promise<void> {
  await page.evaluate(
    (n) =>
      new Promise<void>((r) => {
        let i = 0;
        const f = () => (++i >= n ? r() : requestAnimationFrame(f));
        requestAnimationFrame(f);
      }),
    n,
  );
}

/** A fixed camera, with the lens set at once (the rig would ease into it). */
async function cam(page: Page, pos: V3, look: V3, fov: number): Promise<void> {
  await page.evaluate(
    ({ pos, look, fov }) => {
      const c = (window as any).__game.game.cam;
      c.override = { pos, look, fov };
      c.fov = fov;
      c.camera.fov = fov;
      c.camera.updateProjectionMatrix();
    },
    { pos, look, fov },
  );
}

async function freeze(page: Page, on: boolean): Promise<void> {
  await page.evaluate((on) => ((window as any).__game.game.loop.paused = on), on);
}

/** A light print grade on the game canvas; `bright` lifts the night shots. */
const GRADE = 'contrast(1.07) saturate(1.12)';

async function snap(page: Page, name: string, w: number, h: number, bright = 1): Promise<void> {
  await page.evaluate((f) => (document.querySelector('canvas')!.style.filter = f), `${GRADE} brightness(${bright})`);
  await page.setViewportSize({ width: w, height: h });
  await frames(page, 6);
  await page.waitForTimeout(400);
  await frames(page, 4);
  await page.screenshot({ path: `${OUT}/${name}.jpg`, type: 'jpeg', quality: 93 });
  console.log('saved', name);
}

/** Stand her at (x, z) facing `facing`. Returns the ground under her feet. */
async function stand(page: Page, x: number, z: number, facing: number): Promise<V3> {
  return page.evaluate(
    ({ x, z, facing }) => {
      const api = (window as any).__game;
      const g = api.game;
      api.teleport(x, z);
      g.hero.facing = facing;
      const p = g.hero.pos;
      const y = g.physics.groundHeight(p.x, p.z, p.y + 1) ?? g.world.heightAt(p.x, p.z);
      return [p.x, y, p.z] as [number, number, number];
    },
    { x, z, facing },
  );
}

/** Park a vehicle of `kind` at (x, z) facing yaw; returns its id. */
async function park(page: Page, kind: string, x: number, z: number, yaw: number, colour?: number): Promise<number> {
  return page.evaluate(
    ({ kind, x, z, yaw, colour }) => {
      const g = (window as any).__game.game;
      const y = g.physics.groundHeight(x, z, g.world.heightAt(x, z) + 20) ?? g.world.heightAt(x, z);
      const v = g.spawnVehicle(kind, x, y + 0.3, z, yaw, colour);
      return v.id as number;
    },
    { kind, x, z, yaw, colour },
  );
}

type Pose = Record<string, V3>;

/** Cover poses for her, as bone rotations on top of standing still. */
const POSES: Record<string, Pose> = {
  // a fist in the air, pointing at you with the other hand
  point: {
    hips: [0, 0.18, 0.06],
    chest: [0, -0.12, -0.04],
    head: [-0.06, -0.05, 0.08],
    shoulderL: [-0.25, 0, 2.75],
    elbowL: [-0.45, 0, 0],
    shoulderR: [-1.42, 0.1, -0.15],
    elbowR: [-0.08, 0, 0],
    thighL: [0.05, 0, 0.16],
    thighR: [-0.05, 0, -0.18],
    kneeL: [0.1, 0, 0],
    kneeR: [0.05, 0, 0],
  },
  // both fists up, feet apart
  cheer: {
    hips: [0, 0.22, 0.05],
    chest: [0, -0.1, 0],
    head: [-0.16, -0.08, 0.07],
    shoulderL: [-0.3, 0, 2.45],
    elbowL: [-0.75, 0, 0],
    shoulderR: [-0.25, 0, -2.6],
    elbowR: [-0.6, 0, 0],
    thighL: [0.04, 0, 0.17],
    thighR: [-0.06, 0, -0.17],
    kneeL: [0.1, 0, 0],
    kneeR: [0.06, 0, 0],
  },
};

/** Hold her in a pose: stops her animator and sets the bones directly. */
async function pose(page: Page, name: string | null): Promise<void> {
  await page.evaluate(
    ({ name, poses }) => {
      const g = (window as any).__game.game;
      const m = g.heroModel;
      m.__update ??= m.update;
      if (!name) {
        m.update = m.__update;
        return;
      }
      m.update = () => {};
      const p = poses[name]!;
      for (const [bone, r] of Object.entries(p)) m.root.getObjectByName(bone).rotation.set(r[0], r[1], r[2]);
    },
    { name, poses: POSES },
  );
}

test('cover shots', async ({ page }) => {
  page.on('crash', () => console.log('PAGE CRASHED'));
  page.on('pageerror', (e) => console.log('PAGE ERROR', String(e)));
  page.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', m.text()));
  await page.setViewportSize({ width: 1280, height: 800 });
  await boot(page);
  await page.evaluate(() => (window as any).__game.setQuality('high'));
  await play(page);
  await page.addStyleTag({ content: '#ui, #boot { display: none !important; }' });
  await page.evaluate(() => {
    const api = (window as any).__game;
    api.pauseTime(true);
    // no challenge rings or beams in the pictures
    api.game.challenges.markers.layers.set(7);
  });

  // her, full length, in front of the red Swift Nine on the Front at golden hour
  if (want('hero')) {
    await page.evaluate(() => (window as any).__game.setTime(0.731));
    const g = await stand(page, -46, 193, -Math.PI / 2 + 0.3);
    await park(page, 'swift', g[0] + 3.2, g[2] - 1.6, Math.PI * 0.15, 0xe8402a);
    await simWait(page, 1.4);
    await freeze(page, true);
    await cam(page, [g[0] - 4.6, g[1] + 0.55, g[2] + 1.4], [g[0] + 0.6, g[1] + 1.15, g[2] - 0.3], 36);
    const poses = (process.env.POSE ?? 'cheer').split(',');
    for (const name of poses) {
      await pose(page, name);
      await snap(page, poses.length > 1 ? `hero-${name}` : 'hero', 1100, 1500);
    }
    await pose(page, null);
    await freeze(page, false);
  }

  // the pier and the big wheel at dusk, lights coming on
  if (want('pier')) {
    await page.evaluate(() => (window as any).__game.setTime(0.762));
    await stand(page, 70, 205, Math.PI);
    await simWait(page, 1);
    await freeze(page, true);
    await cam(page, [96, 9, 236], [44, 16, 286], 46);
    await snap(page, 'pier', 1200, 1200);
    await freeze(page, false);
  }

  // the lighthouse at sunset, her on the grass (for the back)
  if (want('lighthouse')) {
    await page.evaluate(() => (window as any).__game.setTime(0.742));
    const g = await stand(page, -238, 196, Math.PI * 0.85);
    await simWait(page, 1);
    await freeze(page, true);
    await cam(page, [g[0] + 9, g[1] + 3.2, g[2] - 14], [-258, g[1] + 14, 246], 44);
    await snap(page, 'lighthouse', 1200, 1200);
    await freeze(page, false);
  }

  // an officer at night, arm out, his car's lights going behind him
  if (want('cop')) {
    await page.evaluate(() => (window as any).__game.setTime(0.9));
    await page.evaluate(() => {
      const api = (window as any).__game;
      const g = api.game;
      const road = g.world.nearestRoad(10, 184);
      const fx = Math.sin(road.yaw);
      const fz = Math.cos(road.yaw);
      const y = (x: number, z: number) => g.physics.groundHeight(x, z, road.y + 5) ?? road.y;
      const id = api.spawn('police');
      const v = g.vehicles.find((o: any) => o.id === id);
      v.place(road.x, y(road.x, road.z), road.z, road.yaw + 0.35);
      v.siren = true;
      v.headlightsOn = true;
      // her, out of the picture down the road
      api.teleport(road.x + fx * 16, road.z + fz * 16);
      const ox = road.x + fx * 4.2 + fz * 0.8;
      const oz = road.z + fz * 4.2 - fx * 0.8;
      const cop = g.life.peds.spawnAt('police', ox, y(ox, oz), oz, road.yaw);
      if (!cop) throw new Error('no officer free');
      (window as any).__cop = cop;
      api.wanted(2);
    });
    await simWait(page, 0.4);
    // stop him and have him aim down the road at her
    await page.evaluate(() => {
      const g = (window as any).__game.game;
      const c = (window as any).__cop;
      c.attackCd = 5;
      g.life.peds.setState(c, 'shoot');
    });
    await page.waitForFunction(
      () => {
        const c = (window as any).__cop;
        return c.active && c.state === 'shoot' && c.t > 0.4;
      },
      null,
      { timeout: 120_000, polling: 50 },
    );
    const shot = await page.evaluate(() => {
      const c = (window as any).__cop;
      const fx = Math.sin(c.facing);
      const fz = Math.cos(c.facing);
      const p = c.pos;
      // in front of him, off to his left, low
      return {
        pos: [p.x + fx * 3.6 + fz * 1.9, p.y + 0.6, p.z + fz * 3.6 - fx * 1.9] as V3,
        look: [p.x - fz * 0.2, p.y + 1.3, p.z + fx * 0.2] as V3,
      };
    });
    // people are shown or hidden for the camera as the world runs, so move
    // the camera first and let a few frames go by before stopping it
    await cam(page, shot.pos, shot.look, 42);
    await frames(page, 3);
    await freeze(page, true);
    await snap(page, 'cop', 1200, 1200, 1.18);
    await freeze(page, false);
    await page.evaluate(() => (window as any).__game.wanted(0));
  }
  // a night chase on the Front: her in the Swift Nine, two police cars behind
  if (want('chase')) {
    await page.evaluate(() => (window as any).__game.setTime(0.9));
    const pose = await page.evaluate(() => {
      const api = (window as any).__game;
      const g = api.game;
      const road = g.world.nearestRoad(-70, 192);
      api.teleport(road.x + 4, road.z + 4);
      return { x: road.x, y: road.y, z: road.z, yaw: road.yaw };
    });
    await page.evaluate((pose) => {
      const api = (window as any).__game;
      const g = api.game;
      const fx = Math.sin(pose.yaw);
      const fz = Math.cos(pose.yaw);
      const put = (kind: string, back: number, side: number, colour?: number) => {
        const id = api.spawn(kind, colour);
        const v = g.vehicles.find((o: any) => o.id === id);
        const x = pose.x - fx * back + fz * side;
        const z = pose.z - fz * back - fx * side;
        v.place(x, g.physics.groundHeight(x, z, pose.y + 5) ?? pose.y, z, pose.yaw);
        v.headlightsOn = true;
        return v;
      };
      const mine = put('swift', 0, 0, 0xe8402a);
      const p1 = put('police', 10, 1.6);
      const p2 = put('police', 19, -1.8);
      p1.siren = true;
      p2.siren = true;
      (window as any).__chase = { mine, p1, p2 };
    }, pose);
    await simWait(page, 0.3);
    await page.evaluate(() => {
      const api = (window as any).__game;
      const v = (window as any).__chase.mine;
      api.teleport(v.phys.pos.x + 2.5, v.phys.pos.z + 2.5);
      api.enterNearest();
    });
    await page.waitForFunction(() => (window as any).__game.state().hero.state === 'driving', null, { timeout: 120_000 });
    await simWait(page, 0.5);
    await freeze(page, true);
    const shot = await page.evaluate((pose) => {
      const v = (window as any).__chase.mine.phys.pos;
      const fx = Math.sin(pose.yaw);
      const fz = Math.cos(pose.yaw);
      // low, ahead and to one side, looking back down the road
      return {
        pos: [v.x + fx * 7.5 + fz * 2.6, v.y + 0.55, v.z + fz * 7.5 - fx * 2.6] as [number, number, number],
        look: [v.x - fx * 9, v.y + 0.9, v.z - fz * 9] as [number, number, number],
      };
    }, pose);
    await cam(page, shot.pos, shot.look, 38);
    await snap(page, 'chase', 1700, 1000);
    await freeze(page, false);
  }

  // for the back: the whole town from above on a bright afternoon
  if (want('town')) {
    await page.evaluate(() => (window as any).__game.setTime(0.6));
    await stand(page, 10, 150, 0);
    await simWait(page, 2);
    await freeze(page, true);
    await cam(page, [-38, 58, 112], [42, 2, 262], 46);
    await frames(page, 30);
    await snap(page, 'town', 1600, 900);
    await freeze(page, false);
  }

  // for the back: her in the Swift Nine on the Front, the beach behind
  if (want('drive')) {
    await page.evaluate(() => (window as any).__game.setTime(0.58));
    const pose = await page.evaluate(() => {
      const api = (window as any).__game;
      const road = api.game.world.nearestRoad(-95, 192);
      api.teleport(road.x + 3, road.z - 3);
      return { x: road.x, y: road.y, z: road.z, yaw: road.yaw };
    });
    const id = await park(page, 'swift', pose.x, pose.z, pose.yaw, 0xe8402a);
    await page.evaluate((id) => {
      const api = (window as any).__game;
      const v = api.game.vehicles.find((o: any) => o.id === id);
      api.teleport(v.phys.pos.x + 2, v.phys.pos.z - 2);
      api.enterNearest();
    }, id);
    await page.waitForFunction(() => (window as any).__game.state().hero.state === 'driving', null, { timeout: 120_000 });
    await simWait(page, 0.8);
    await freeze(page, true);
    const shot = await page.evaluate(() => {
      const v = (window as any).__game.game.hero.vehicle.phys;
      const p = v.pos;
      const fx = v.fwd.x;
      const fz = v.fwd.z;
      // ahead of the car on the town side, looking back across it to the sea
      const sx = fz > 0 ? -1 : 1;
      return {
        pos: [p.x + fx * 5.2 + fz * 2.8 * sx, p.y + 0.5, p.z + fz * 5.2 - fx * 2.8 * sx] as V3,
        look: [p.x - fx * 1.2, p.y + 0.8, p.z - fz * 1.2] as V3,
      };
    });
    await cam(page, shot.pos, shot.look, 44);
    await snap(page, 'drive', 1600, 900);
    await freeze(page, false);
    await page.evaluate(() => (window as any).__game.exit());
    await simWait(page, 1);
  }

  // a smash: the Swift Nine through a stack of crates in the drift yard
  if (want('smash')) {
    await page.evaluate(() => (window as any).__game.setTime(0.724));
    const g = await stand(page, 241, -26, 0);
    const n = await page.evaluate((gy) => {
      const game = (window as any).__game.game;
      const props = (game.world.props as any).props.filter((p: any) => p.kind === 'crate' || p.kind === 'barrel');
      // a wall of crates and barrels across the yard, a second row on top
      const spots: [number, number, number][] = [];
      for (const [i, x] of [-1.9, -0.95, 0, 0.95, 1.9].entries()) spots.push([237 + x, gy + 0.46, 12 + (i % 2) * 0.3]);
      for (const x of [-1.45, -0.5, 0.45, 1.4]) spots.push([237 + x, gy + 1.38, 12.15]);
      for (const x of [-0.95, 0.0, 0.95]) spots.push([237 + x, gy + 0.46, 13.4]);
      for (const x of [-0.5, 0.5]) spots.push([237 + x, gy + 2.3, 12.15]);
      let k = 0;
      for (const p of props) {
        const s = spots[k++];
        if (!s) break;
        p.home.set(s[0], p.kind === 'barrel' ? s[1] + 0.03 : s[1], s[2]);
        p.hit = true;
      }
      game.world.props.restore(237, 12, 30);
      return k;
    }, g[1]);
    console.log('stacked', n);
    const id = await park(page, 'swift', 237, -24, 0, 0xe8402a);
    await page.evaluate((id) => {
      const api = (window as any).__game;
      const v = api.game.vehicles.find((o: any) => o.id === id);
      api.teleport(v.phys.pos.x + 2.4, v.phys.pos.z);
      api.enterNearest();
    }, id);
    await page.waitForFunction(() => (window as any).__game.state().hero.state === 'driving', null, { timeout: 120_000 });
    await simWait(page, 0.5);
    // freeze a moment after the first crate goes
    await page.evaluate(() => {
      const g = (window as any).__game.game;
      let t0 = -1;
      g.events.on('smash', () => {
        if (t0 < 0) t0 = g.simTime;
      });
      const tick = () => {
        if (t0 >= 0 && g.simTime >= t0 + 0.2) {
          g.loop.paused = true;
          return;
        }
        requestAnimationFrame(tick);
      };
      tick();
    });
    await page.keyboard.down('KeyW');
    await page.keyboard.down('ShiftLeft');
    await page.waitForFunction(() => (window as any).__game.game.loop.paused === true, null, { timeout: 600_000, polling: 50 });
    await page.keyboard.up('ShiftLeft');
    await page.keyboard.up('KeyW');
    const c = await page.evaluate(() => {
      const p = (window as any).__game.game.hero.vehicle.phys.pos;
      return [p.x, p.y, p.z];
    });
    await cam(page, [c[0] + 5.2, c[1] + 0.7, c[2] + 8.5], [c[0] - 0.3, c[1] + 1.0, c[2] + 0.5], 50);
    await snap(page, 'smash', 1600, 1100);
    await freeze(page, false);
    await page.evaluate(() => (window as any).__game.exit());
    await simWait(page, 1);
  }

  // Jumpers Point: the Swift Nine at the top of its flight
  if (want('jump')) {
    await page.evaluate(() => (window as any).__game.setTime(0.733));
    const st = await page.evaluate(() => (window as any).__game.challenges().find((c: any) => c.id === 'jumpers').start);
    await stand(page, st.x + 3, st.z + 3, 0);
    const id = await park(page, 'swift', st.x, st.z, st.yaw, 0xe8402a);
    await page.evaluate((id) => {
      const api = (window as any).__game;
      const v = api.game.vehicles.find((o: any) => o.id === id);
      api.teleport(v.phys.pos.x - Math.cos(v.phys.pos.y * 0) * 2.4, v.phys.pos.z + 1.2);
      api.enterNearest();
    }, id);
    await page.waitForFunction(() => (window as any).__game.state().hero.state === 'driving', null, { timeout: 120_000 });
    await page.evaluate(() => {
      const api = (window as any).__game;
      const g = api.game;
      api.raceBot(true);
      api.startChallenge('jumpers');
      let air = false;
      const tick = () => {
        const v = g.hero.vehicle;
        if (v) {
          const p = v.phys.pos;
          const h = p.y - Math.max(g.world.heightAt(p.x, p.z), g.world.seaLevel ?? -1e9);
          if (v.phys.groundedCount === 0 && h > 2) air = true;
          // near the top of the arc
          if (air && h > 4 && v.phys.vel.y < 1) {
            g.loop.paused = true;
            return;
          }
        }
        requestAnimationFrame(tick);
      };
      tick();
    });
    await page.waitForFunction(() => (window as any).__game.game.loop.paused === true, null, { timeout: 900_000, polling: 50 });
    const c = await page.evaluate(() => {
      const v = (window as any).__game.game.hero.vehicle.phys;
      return { p: [v.pos.x, v.pos.y, v.pos.z], f: [v.fwd.x, v.fwd.z] };
    });
    const [fx, fz] = c.f;
    // from the side and a little below, the sea and sky behind
    await cam(
      page,
      [c.p[0] - fz * 13 + fx * 5, c.p[1] - 2.5, c.p[2] + fx * 13 + fz * 5],
      [c.p[0] + fx * 2, c.p[1] + 0.3, c.p[2] + fz * 2],
      44,
    );
    await snap(page, 'jump', 1700, 1000);
    await page.evaluate(() => (window as any).__game.raceBot(false));
    await freeze(page, false);
  }
});
