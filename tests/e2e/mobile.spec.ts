// A phone in landscape: real touch events (through the DevTools protocol, so
// the browser turns them into pointer events exactly as a phone would). The
// title fits, Play shows the touch controls, the stick walks her, Get in and
// Gas drive, Menu opens Progress, the map and photo mode open and close by
// tap, a fast double tap never zooms the page, and portrait shows the rotate
// card. Fails on any console error.

import { devices, expect, test, type CDPSession, type Page } from '@playwright/test';
import { boot, state, watchErrors } from './helpers';

const { defaultBrowserType: _browser, ...phone } = devices['iPhone 13 landscape'];
test.use({ ...phone });
test.setTimeout(300_000);

const dir = 'screenshots/latest';

async function shot(page: Page, name: string): Promise<void> {
  if (process.env.SHOTS) await page.screenshot({ path: `${dir}/${name}.png` });
}

async function simWait(page: Page, seconds: number): Promise<void> {
  const t0 = (await state(page)).simTime as number;
  await page.waitForFunction((t) => (window as any).__game.state().simTime >= t, t0 + seconds, { timeout: 120_000, polling: 100 });
}

type Pt = { x: number; y: number; id: number };

class Fingers {
  private down = new Map<number, Pt>();
  constructor(private cdp: CDPSession) {}
  private send(type: 'touchStart' | 'touchMove' | 'touchEnd') {
    return this.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...this.down.values()].map((p) => ({ x: p.x, y: p.y, id: p.id, radiusX: 8, radiusY: 8, force: 1 })) });
  }
  async start(id: number, x: number, y: number) {
    this.down.set(id, { x, y, id });
    await this.send('touchStart');
  }
  async move(id: number, x: number, y: number, steps = 6) {
    const p = this.down.get(id)!;
    const x0 = p.x;
    const y0 = p.y;
    for (let i = 1; i <= steps; i++) {
      p.x = x0 + ((x - x0) * i) / steps;
      p.y = y0 + ((y - y0) * i) / steps;
      await this.send('touchMove');
    }
  }
  async end(id: number) {
    this.down.delete(id);
    await this.send('touchEnd');
  }
}

async function center(page: Page, testId: string): Promise<{ x: number; y: number }> {
  const b = await page.getByTestId(testId).boundingBox();
  expect(b, testId).not.toBeNull();
  return { x: b!.x + b!.width / 2, y: b!.y + b!.height / 2 };
}

/** Hold an on-screen button for a stretch of game time. */
async function holdButton(page: Page, f: Fingers, testId: string, sim: number, id = 7): Promise<void> {
  const c = await center(page, testId);
  await f.start(id, c.x, c.y);
  try {
    await simWait(page, sim);
  } finally {
    await f.end(id);
  }
}

test('phone: touch controls drive the whole game', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  const vp = page.viewportSize()!;

  // the title fits a short landscape screen and talks about thumbs, not keys
  const playBox = await page.getByTestId('play').boundingBox();
  expect(playBox!.y + playBox!.height).toBeLessThanOrEqual(vp.height);
  await expect(page.locator('.title-foot .touch-only')).toBeVisible();
  await expect(page.locator('.title-foot .keys-only')).toBeHidden();
  await shot(page, 'mobile-title');

  await page.getByTestId('play').tap();
  await page.waitForFunction(() => (window as any).__game?.state().touchMode === 'foot');
  let s = await state(page);
  expect(s.touch).toBe(true);
  expect(s.playing).toBe(true);
  // phones start light
  expect(s.quality).toBe('low');
  expect(s.pixelRatio).toBeLessThanOrEqual(1.25);
  await expect(page.getByTestId('t-jump')).toBeVisible();
  await page.evaluate(() => (window as any).__game.pauseTime(true));
  await simWait(page, 0.5);
  await shot(page, 'mobile-foot');

  const cdp = await page.context().newCDPSession(page);
  const f = new Fingers(cdp);

  // the stick: thumb down on the left, push up, she runs forward
  s = await state(page);
  const p0 = s.hero;
  await f.start(1, 110, vp.height - 110);
  await f.move(1, 110, vp.height - 175);
  await simWait(page, 1.5);
  s = await state(page);
  expect(s.input.moveY).toBeGreaterThan(0.5);
  await f.end(1);
  const walked = Math.hypot(s.hero.x - p0.x, s.hero.z - p0.z);
  console.log('walked', walked.toFixed(1));
  expect(walked).toBeGreaterThan(2);
  await simWait(page, 0.2);
  expect((await state(page)).input.moveY).toBe(0);

  // dragging on the right turns the camera
  const yaw0 = (await state(page)).camYaw as number;
  await f.start(2, vp.width * 0.6, vp.height * 0.4);
  await f.move(2, vp.width * 0.6 - 160, vp.height * 0.4, 10);
  await f.end(2);
  await simWait(page, 0.3);
  const yaw1 = (await state(page)).camYaw as number;
  console.log('yaw', yaw0.toFixed(2), '->', yaw1.toFixed(2));
  expect(Math.abs(yaw1 - yaw0)).toBeGreaterThan(0.2);

  // Get in glows next to a car, and takes it
  await page.evaluate(() => {
    const g = (window as any).__game;
    const v = g.game.vehicles[0];
    g.teleport(v.phys.pos.x + 3, v.phys.pos.z);
  });
  await simWait(page, 0.4);
  await expect(page.getByTestId('t-get-in')).toHaveClass(/glow/);
  await expect(page.locator('.prompt kbd')).toHaveText('Get in');
  await page.getByTestId('t-get-in').tap();
  await page.waitForFunction(() => (window as any).__game.state().hero.state === 'driving', null, { timeout: 20_000 });
  await page.waitForFunction(() => (window as any).__game.state().touchMode === 'car');
  await expect(page.getByTestId('t-gas')).toBeVisible();
  await shot(page, 'mobile-car');

  // Gas drives; the stick steers while the gas is held (two thumbs at once)
  await holdButton(page, f, 't-gas', 2.0);
  s = await state(page);
  console.log('speed after gas', s.vehicle.speed.toFixed(1));
  expect(s.vehicle.speed).toBeGreaterThan(4);
  const gas = await center(page, 't-gas');
  await f.start(3, gas.x, gas.y);
  await f.start(4, 110, vp.height - 110);
  await f.move(4, 170, vp.height - 110);
  await simWait(page, 0.5);
  s = await state(page);
  expect(s.input.moveX).toBeGreaterThan(0.5);
  expect(s.input.throttle).toBe(1);
  await f.end(4);
  await f.end(3);
  await shot(page, 'mobile-driving');

  // Menu pauses; Progress lists her stats
  await page.getByTestId('t-menu').tap();
  await page.waitForFunction(() => (window as any).__game.state().paused === true);
  await page.getByTestId('progress').tap();
  const table = page.getByTestId('progress-table');
  await expect(table).toBeVisible();
  await expect(table).toContainText('Distance driven');
  await expect(table).toContainText('Vehicles taken');
  await shot(page, 'mobile-progress');
  s = await state(page);
  expect(s.stats.carsTaken).toBeGreaterThanOrEqual(1);
  expect(s.stats.distanceDriven).toBeGreaterThan(3);
  await page.getByRole('button', { name: 'Back' }).tap();
  await page.getByTestId('resume').tap();
  await page.waitForFunction(() => (window as any).__game.state().paused === false);

  // the map opens from its button, pinches and drags, and closes with a tap
  await page.getByTestId('t-map').tap();
  await page.waitForFunction(() => (window as any).__game.state().map === true);
  await expect(page.locator('.citymap .touch-only')).toBeVisible();
  await shot(page, 'mobile-map');
  await page.waitForTimeout(400);
  const mapView = () => page.evaluate(() => {
    const m = (window as any).__game.game.map;
    return { zoom: m.zoom as number, cx: m.cx as number, cz: m.cz as number, open: m.open as boolean };
  });
  // two fingers spread apart: it zooms in, and stays open
  await page.evaluate(({ w, h }) => {
    const canvas = document.querySelector('.citymap canvas')!;
    const fire = (type: string, id: number, x: number, y: number) =>
      canvas.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', isPrimary: id === 21, clientX: x, clientY: y, bubbles: true }));
    const cx = w / 2;
    const cy = h / 2;
    fire('pointerdown', 21, cx - 30, cy);
    fire('pointerdown', 22, cx + 30, cy);
    for (let i = 1; i <= 10; i++) {
      fire('pointermove', 21, cx - 30 - i * 8, cy);
      fire('pointermove', 22, cx + 30 + i * 8, cy);
    }
    fire('pointerup', 21, cx - 110, cy);
    fire('pointerup', 22, cx + 110, cy);
  }, { w: vp.width, h: vp.height });
  let view = await mapView();
  console.log('map after a pinch:', view);
  expect(view.zoom).toBeGreaterThan(2);
  expect(view.open).toBe(true);
  // one finger drags it
  await page.evaluate(({ w, h }) => {
    const canvas = document.querySelector('.citymap canvas')!;
    const fire = (type: string, x: number, y: number) =>
      canvas.dispatchEvent(new PointerEvent(type, { pointerId: 23, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true }));
    fire('pointerdown', w / 2, h / 2);
    for (let i = 1; i <= 10; i++) fire('pointermove', w / 2 + i * 6, h / 2 + i * 4);
    fire('pointerup', w / 2 + 60, h / 2 + 40);
  }, { w: vp.width, h: vp.height });
  const dragged = await mapView();
  console.log('map after a drag:', dragged);
  expect(Math.hypot(dragged.cx - view.cx, dragged.cz - view.cz)).toBeGreaterThan(5);
  expect(dragged.open).toBe(true);
  await page.waitForTimeout(300);
  await shot(page, 'mobile-map-zoomed');
  // its buttons do not close it
  await page.getByTestId('map-fit').tap();
  await page.waitForFunction(() => (window as any).__game.game.map.zoom === 1);
  await page.getByTestId('map-me').tap();
  view = await mapView();
  expect(view.zoom).toBeGreaterThan(2);
  expect(view.open).toBe(true);
  await page.locator('.citymap').tap({ position: { x: vp.width / 2, y: vp.height / 2 } });
  await page.waitForFunction(() => (window as any).__game.state().map === false);

  // photo mode: its own buttons, and Back hands control back
  await page.getByTestId('t-photo').tap();
  await page.waitForFunction(() => (window as any).__game.state().photo === true);
  await expect(page.getByTestId('t-shutter')).toBeVisible();
  await shot(page, 'mobile-photo');
  await page.getByTestId('t-photo-back').tap();
  await page.waitForFunction(() => (window as any).__game.state().photo === false);
  await page.waitForFunction(() => (window as any).__game.state().touchMode === 'car');

  // Get out
  await page.getByTestId('t-get-out').tap();
  await page.waitForFunction(() => (window as any).__game.state().hero.state !== 'driving', null, { timeout: 20_000 });

  // a real key press hands control back to the keyboard
  await page.keyboard.press('KeyT');
  expect((await state(page)).touch).toBe(false);

  expect((await state(page)).nan).toBe(false);
  expect(errors, errors.join('\n')).toEqual([]);
});

/**
 * Two quick taps in one spot, the way a thumb hammers a button: 110 ms apart
 * by the event clock (the software renderer can take a second to handle each
 * one, so the wall clock would make them look like two separate taps).
 * Returns the time of the first, in seconds since the epoch.
 */
async function doubleTap(cdp: CDPSession, x: number, y: number): Promise<number> {
  const t0 = Date.now() / 1000;
  for (let i = 0; i < 2; i++) {
    const at = t0 + i * 0.11;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', timestamp: at, touchPoints: [{ x, y, id: 9, radiusX: 8, radiusY: 8, force: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', timestamp: at + 0.03, touchPoints: [] });
  }
  return t0;
}

test('phone: a quick double tap never zooms, and every tap still counts', async ({ page }) => {
  const errors = watchErrors(page);
  await boot(page);
  await page.evaluate(() => {
    (window as any).__ends = [];
    window.addEventListener('touchend', (e) => (window as any).__ends.push(e.defaultPrevented), { passive: true });
  });
  const ends = () => page.evaluate(() => (window as any).__ends.splice(0) as boolean[]);
  const cdp = await page.context().newCDPSession(page);
  await page.getByTestId('play').tap();
  await page.waitForFunction(() => (window as any).__game?.state().touchMode === 'foot');
  await ends();

  // hammering Jump: the pad cancels both touchends, so the browser has nothing to zoom on
  const jump = await center(page, 't-jump');
  await doubleTap(cdp, jump.x, jump.y);
  expect(await ends()).toEqual([true, true]);

  // in the menu, whose panels scroll: the second tap is cancelled and its click sent by hand
  await page.getByTestId('t-menu').tap();
  await page.waitForFunction(() => (window as any).__game.state().paused === true);
  await page.evaluate(() => {
    const b = document.createElement('button');
    b.id = 'tap-counter';
    b.textContent = 'Tap me';
    b.onclick = () => ((window as any).__taps = ((window as any).__taps ?? 0) + 1);
    document.querySelector('.panel')!.prepend(b);
  });
  const rescued0 = await page.evaluate(() => (window as any).__tapZoom.rescued as number);
  const b = (await page.locator('#tap-counter').boundingBox())!;
  await ends();
  const t0 = await doubleTap(cdp, b.x + b.width / 2, b.y + b.height / 2);
  expect(await ends()).toEqual([false, true]);
  expect(await page.evaluate(() => (window as any).__taps)).toBe(2);
  expect(await page.evaluate(() => (window as any).__tapZoom.rescued as number)).toBe(rescued0 + 1);

  // a quick flick is a scroll, not a tap: no click and nothing cancelled
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', timestamp: t0 + 0.25, touchPoints: [{ x: b.x + 10, y: b.y + 10, id: 9 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', timestamp: t0 + 0.28, touchPoints: [{ x: b.x + 10, y: b.y + 60, id: 9 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', timestamp: t0 + 0.31, touchPoints: [] });
  expect(await ends()).toEqual([false]);
  expect(await page.evaluate(() => (window as any).__taps)).toBe(2);
  expect(await page.evaluate(() => visualViewport!.scale)).toBe(1);

  // the save code box is 16px, the size under which iPhone Safari zooms into a text box
  await page.getByTestId('progress').tap();
  await page.getByRole('button', { name: 'Copy save code' }).tap();
  expect(await page.locator('textarea.code').evaluate((t) => getComputedStyle(t).fontSize)).toBe('16px');
  expect(errors, errors.join('\n')).toEqual([]);
});

test('phone: portrait shows the rotate card, which can be waved away', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page);
  const card = page.locator('.rotate-card');
  await expect(card).toBeVisible();
  await shot(page, 'mobile-portrait');
  await page.getByRole('button', { name: 'Play upright anyway' }).tap();
  await expect(card).toBeHidden();
  await page.getByTestId('play').tap();
  await page.waitForFunction(() => (window as any).__game?.state().playing === true);
  expect(errors, errors.join('\n')).toEqual([]);
});
