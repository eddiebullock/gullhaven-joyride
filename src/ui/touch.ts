// On-screen touch controls for phones and tablets.
//
// Left of the screen: a floating stick that appears under the thumb. Right of
// the screen: drag anywhere that is not a button to turn the camera. Buttons
// press virtual keys on Input, so the hero, vehicles and menus behave exactly
// as they do with a keyboard. Every finger is tracked by pointer id, so a thumb
// on the stick, one on a pedal and one on the camera never steal from each other.

import { DEVICE } from '../core/device';
import type { Input } from '../core/input';
import { el } from './dom';

export type TouchMode = 'off' | 'foot' | 'car' | 'photo';

interface Btn {
  label: string;
  code: string;
  cls?: string;
  id?: string;
}

const TOP: Btn[] = [
  { label: 'Menu', code: 'Escape', id: 'menu' },
  { label: 'Map', code: 'KeyM', id: 'map' },
  { label: 'Photo', code: 'KeyP', id: 'photo' },
  { label: '?', code: 'KeyH', id: 'help' },
];

const FOOT: Btn[] = [
  { label: 'Jump', code: 'Space', cls: 'big a', id: 'jump' },
  { label: 'Punch', code: 'KeyE', cls: 'b', id: 'punch' },
  { label: 'Shoot', code: 'KeyQ', cls: 'c', id: 'shoot' },
  { label: 'Get in', code: 'KeyF', cls: 'd', id: 'get-in' },
  { label: 'Dance', code: 'KeyG', cls: 'e small', id: 'dance' },
  { label: 'Swap gun', code: 'KeyV', cls: 'f small', id: 'swap' },
];

const CAR: Btn[] = [
  { label: 'Gas', code: 'KeyW', cls: 'pedal gas', id: 'gas' },
  { label: 'Brake', code: 'KeyS', cls: 'pedal brake', id: 'brake' },
  { label: 'Drift', code: 'Space', cls: 'b', id: 'drift' },
  { label: 'Boost', code: 'ShiftLeft', cls: 'c', id: 'boost' },
  { label: 'Get out', code: 'KeyF', cls: 'd', id: 'get-out' },
  { label: 'Horn', code: 'KeyE', cls: 'e small', id: 'horn' },
  { label: 'Shoot', code: 'KeyQ', cls: 'f small', id: 'car-shoot' },
  { label: 'Reset', code: 'KeyR', cls: 'g small', id: 'reset' },
  { label: 'Radio', code: 'BracketRight', cls: 'h small', id: 'radio' },
];

const PHOTO: Btn[] = [
  { label: 'Save', code: 'Enter', cls: 'big a', id: 'shutter' },
  { label: 'Up', code: 'KeyE', cls: 'b', id: 'cam-up' },
  { label: 'Down', code: 'KeyQ', cls: 'c', id: 'cam-down' },
  { label: 'Zoom in', code: 'KeyZ', cls: 'd', id: 'zoom-in' },
  { label: 'Zoom out', code: 'KeyX', cls: 'e', id: 'zoom-out' },
  { label: 'Hide', code: 'KeyH', cls: 'f small', id: 'hide' },
  { label: 'Back', code: 'KeyP', cls: 'g small', id: 'photo-back' },
];

/** Stick travel in CSS pixels. */
const RADIUS = 58;
const DEADZONE = 0.12;
/** Turn rate relative to a mouse drag of the same distance. */
const LOOK_GAIN = 1.35;

type Finger =
  | { kind: 'stick'; ox: number; oy: number }
  | { kind: 'look'; x: number; y: number }
  | { kind: 'button'; code: string; el: HTMLElement };

export class TouchControls {
  readonly root: HTMLDivElement;
  private stickEl: HTMLDivElement;
  private knob: HTMLDivElement;
  private clusters: Record<Exclude<TouchMode, 'off'>, HTMLDivElement>;
  private fingers = new Map<number, Finger>();
  private stickId = -1;
  private sprinting = false;
  private mode: TouchMode = 'off';
  private glowing = new Set<string>();
  /** The controls are shown (a touch device, or a touch was seen). */
  active = false;

  constructor(
    parent: HTMLElement,
    private input: Input,
  ) {
    this.root = el('div', 'tpad', '', parent);
    this.root.setAttribute('data-testid', 'touch');
    this.stickEl = el('div', 't-stick', '', this.root);
    this.knob = el('div', 't-knob', '', this.stickEl);
    const top = el('div', 't-top', '', this.root);
    for (const b of TOP) this.button(b, top);
    this.clusters = {
      foot: this.cluster('foot', FOOT),
      car: this.cluster('car', CAR),
      photo: this.cluster('photo', PHOTO),
    };

    // portrait: a gentle nudge to turn the phone, never a wall
    const card = el('div', 'rotate-card', '', parent);
    el('div', 'rc-phone', '', card);
    el('div', 'rc-title', 'Turn your phone sideways', card);
    el('div', 'rc-sub', 'Smal Joyride plays best in landscape.', card);
    const anyway = el('button', 'rc-btn', 'Play upright anyway', card);
    anyway.addEventListener('click', () => document.body.classList.add('portrait-ok'));

    const r = this.root;
    r.addEventListener('pointerdown', this.onDown, { passive: false });
    r.addEventListener('pointermove', this.onMove, { passive: false });
    r.addEventListener('pointerup', this.onUp);
    r.addEventListener('pointercancel', this.onUp);
    r.addEventListener('lostpointercapture', this.onUp);
    r.addEventListener('contextmenu', (e) => e.preventDefault());
    // the pad runs on pointer events, so it needs no clicks: cancelling every
    // touchend here means a fast double tap on Jump or Shoot can never zoom
    r.addEventListener(
      'touchend',
      (e) => {
        if (e.cancelable) e.preventDefault();
      },
      { passive: false },
    );

    // any touch anywhere switches the controls on; a real key switches them off
    window.addEventListener(
      'pointerdown',
      (e) => {
        if (e.pointerType === 'touch') this.setActive(true);
      },
      { capture: true, passive: true },
    );
    input.onPhysicalKey = () => {
      if (!DEVICE.touchForced && this.active) this.setActive(false);
    };
    window.addEventListener('blur', () => this.releaseAll());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.releaseAll();
    });
    // iOS Safari: no pinch zoom over the game
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    // buttons scale with the screen height, within reason
    const fit = () => {
      const s = Math.max(0.72, Math.min(1.3, window.innerHeight / 430));
      document.documentElement.style.setProperty('--s', s.toFixed(3));
    };
    fit();
    window.addEventListener('resize', fit);
    this.setActive(DEVICE.touchFirst);
  }

  private cluster(name: string, buttons: Btn[]): HTMLDivElement {
    const c = el('div', `t-cluster t-${name}`, '', this.root);
    for (const b of buttons) this.button(b, c);
    return c;
  }

  private button(b: Btn, parent: HTMLElement): HTMLElement {
    const e = el('div', `t-btn ${b.cls ?? ''}`, '', parent);
    el('span', '', b.label, e);
    e.dataset.code = b.code;
    if (b.id) e.setAttribute('data-testid', `t-${b.id}`);
    if (b.id) e.dataset.id = b.id;
    return e;
  }

  setActive(on: boolean): void {
    if (on === this.active) return;
    this.active = on;
    document.body.classList.toggle('touch', on);
    if (!on) this.releaseAll();
    this.applyMode();
  }

  /** Foot, car or photo controls; off on the title screen and behind the map. */
  setMode(mode: TouchMode): void {
    if (mode === this.mode) return;
    const was = this.mode;
    this.mode = mode;
    // a held button may be about to vanish: let go of it (the stick can stay)
    for (const [id, f] of this.fingers) {
      if (f.kind === 'button') {
        this.input.virtualKey(f.code, false);
        f.el.classList.remove('down');
        this.fingers.delete(id);
      }
    }
    if (mode === 'off' || mode === 'photo' || was === 'photo') this.releaseStick();
    else if (this.sprinting && mode !== 'foot') {
      // the rim-sprint Shift would otherwise become a held Boost in the car
      this.sprinting = false;
      this.input.virtualKey('ShiftLeft', false);
    }
    this.applyMode();
  }

  private applyMode(): void {
    const show = this.active && this.mode !== 'off';
    this.root.style.display = show ? 'block' : 'none';
    for (const [k, c] of Object.entries(this.clusters)) c.style.display = k === this.mode ? 'block' : 'none';
    this.root.dataset.mode = this.mode;
  }

  private craft: 'car' | 'boat' | 'heli' | 'plane' = 'car';

  /** In the aircraft Drift and Boost go up and down (and the pedals fly a helicopter): say so on the buttons. */
  setCraft(kind: 'car' | 'boat' | 'heli' | 'plane'): void {
    if (kind === this.craft) return;
    this.craft = kind;
    const labels: Record<string, string> =
      kind === 'heli'
        ? { gas: 'Forward', brake: 'Back', drift: 'Up', boost: 'Down' }
        : kind === 'plane'
          ? { gas: 'Faster', brake: 'Slower', drift: 'Up', boost: 'Down' }
          : { gas: 'Gas', brake: 'Brake', drift: 'Drift', boost: 'Boost' };
    for (const [id, text] of Object.entries(labels)) {
      const span = this.root.querySelector(`[data-id="${id}"] span`);
      if (span) span.textContent = text;
    }
  }

  /** Make a button pulse, such as Get in when a car is in reach. */
  glow(id: string, on: boolean): void {
    if (on === this.glowing.has(id)) return;
    if (on) this.glowing.add(id);
    else this.glowing.delete(id);
    this.root.querySelector(`[data-id="${id}"]`)?.classList.toggle('glow', on);
  }

  // ---- pointers -------------------------------------------------------------

  private onDown = (e: PointerEvent): void => {
    e.preventDefault();
    try {
      this.root.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('.t-btn');
    if (target?.dataset.code) {
      const code = target.dataset.code;
      this.fingers.set(e.pointerId, { kind: 'button', code, el: target });
      target.classList.add('down');
      this.input.virtualKey(code, true);
      return;
    }
    const w = window.innerWidth;
    if (e.clientX < w * 0.45 && this.stickId < 0 && this.mode !== 'off') {
      // keep the whole base on screen
      const ox = Math.max(RADIUS + 12, Math.min(w * 0.45, e.clientX));
      const oy = Math.max(RADIUS + 12, Math.min(window.innerHeight - RADIUS - 12, e.clientY));
      this.stickId = e.pointerId;
      this.fingers.set(e.pointerId, { kind: 'stick', ox, oy });
      this.stickEl.classList.add('live');
      this.stickEl.style.left = `${ox}px`;
      this.stickEl.style.top = `${oy}px`;
      this.moveStick(e.clientX - ox, e.clientY - oy);
      return;
    }
    this.fingers.set(e.pointerId, { kind: 'look', x: e.clientX, y: e.clientY });
  };

  private onMove = (e: PointerEvent): void => {
    const f = this.fingers.get(e.pointerId);
    if (!f) return;
    e.preventDefault();
    if (f.kind === 'stick') this.moveStick(e.clientX - f.ox, e.clientY - f.oy);
    else if (f.kind === 'look') {
      this.input.addTouchLook((e.clientX - f.x) * LOOK_GAIN, (e.clientY - f.y) * LOOK_GAIN);
      f.x = e.clientX;
      f.y = e.clientY;
    }
  };

  private onUp = (e: PointerEvent): void => {
    const f = this.fingers.get(e.pointerId);
    if (!f) return;
    this.fingers.delete(e.pointerId);
    if (f.kind === 'button') {
      f.el.classList.remove('down');
      this.input.virtualKey(f.code, false);
    } else if (f.kind === 'stick') this.releaseStick();
  };

  private moveStick(dx: number, dy: number): void {
    let x = dx / RADIUS;
    let y = -dy / RADIUS;
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    this.knob.style.transform = `translate(${x * RADIUS}px, ${-y * RADIUS}px)`;
    const m = Math.min(1, len);
    if (m < DEADZONE) {
      this.input.setStick(0, 0);
    } else {
      // rescale past the dead zone so small pushes still creep
      const k = (m - DEADZONE) / (1 - DEADZONE) / (m || 1);
      // in a vehicle the stick only steers, so a wobbly thumb never brakes
      this.input.setStick(x * k, this.mode === 'car' ? 0 : y * k);
    }
    // on foot, pushing to the rim sprints
    const sprint = this.mode === 'foot' && (this.sprinting ? m > 0.8 : m > 0.94);
    if (sprint !== this.sprinting) {
      this.sprinting = sprint;
      this.input.virtualKey('ShiftLeft', sprint);
    }
  }

  private releaseStick(): void {
    if (this.stickId >= 0) this.fingers.delete(this.stickId);
    this.stickId = -1;
    this.stickEl.classList.remove('live');
    this.knob.style.transform = '';
    this.input.setStick(0, 0);
    if (this.sprinting) {
      this.sprinting = false;
      this.input.virtualKey('ShiftLeft', false);
    }
  }

  /** Let go of everything (blur, hidden page, controls switched off). */
  releaseAll(): void {
    for (const f of this.fingers.values()) {
      if (f.kind === 'button') {
        f.el.classList.remove('down');
        this.input.virtualKey(f.code, false);
      }
    }
    this.fingers.clear();
    this.releaseStick();
  }
}
