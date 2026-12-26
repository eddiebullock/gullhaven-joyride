// Keyboard-first input with optional mouse drag, standard gamepads and the
// on-screen touch controls (which press virtual keys and move a virtual stick,
// so nothing downstream needs to know about touch).
//
// Presses are latched into two queues: one read by the fixed physics step and
// one read once per rendered frame by the interface, so a quick tap is never
// lost or double-counted whatever the frame rate.

export type Action =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'sprint'
  | 'jump'
  | 'enter'
  | 'interact'
  | 'fire'
  | 'dance'
  | 'reset'
  | 'map'
  | 'time'
  | 'photo'
  | 'pause'
  | 'radioPrev'
  | 'radioNext'
  | 'lookBack'
  | 'swap'
  | 'gun1'
  | 'gun2'
  | 'gun3'
  | 'gun4'
  | 'gun5'
  | 'gun6'
  | 'debug'
  | 'help';

const BINDINGS: Record<Action, string[]> = {
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  sprint: ['ShiftLeft', 'ShiftRight'],
  jump: ['Space'],
  enter: ['KeyF'],
  interact: ['KeyE'],
  fire: ['KeyQ'],
  dance: ['KeyG'],
  reset: ['KeyR'],
  map: ['KeyM'],
  time: ['KeyT'],
  photo: ['KeyP'],
  pause: ['Escape'],
  radioPrev: ['BracketLeft'],
  radioNext: ['BracketRight'],
  lookBack: ['KeyC'],
  swap: ['KeyV'],
  gun1: ['Digit1'],
  gun2: ['Digit2'],
  gun3: ['Digit3'],
  gun4: ['Digit4'],
  gun5: ['Digit5'],
  gun6: ['Digit6'],
  debug: ['F3'],
  help: ['KeyH', 'Slash'],
};

/** Keys that are never a sign of anything (modifiers and the like). */
const QUIET = /^(Shift|Control|Alt|Meta|OS|CapsLock|Tab|Fn|Escape|F\d+)/;

const CODE_TO_ACTIONS = new Map<string, Action[]>();
for (const [action, codes] of Object.entries(BINDINGS) as [Action, string[]][]) {
  for (const c of codes) {
    const list = CODE_TO_ACTIONS.get(c) ?? [];
    list.push(action);
    CODE_TO_ACTIONS.set(c, list);
  }
}

/** Keys whose browser default (scrolling, find bar) must be suppressed. */
const SWALLOW = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'F3',
  'Tab',
  'PageUp',
  'PageDown',
  'Home',
  'End',
  'Slash',
  'Quote',
]);

// Standard gamepad mapping button indices.
const PAD: Partial<Record<Action, number[]>> = {
  jump: [0],
  enter: [3],
  interact: [2],
  fire: [4],
  sprint: [5, 10],
  dance: [12],
  reset: [13],
  map: [8],
  pause: [9],
  radioPrev: [14],
  radioNext: [15],
  lookBack: [1],
  time: [11],
};

export class Input {
  private keys = new Set<string>();
  private simQueue = new Set<Action>();
  private simStep = new Set<Action>();
  private uiQueue = new Set<Action>();
  private uiFrame = new Set<Action>();
  private padHeld = new Set<Action>();
  private padPrev = new Set<Action>();

  /** Analog values, refreshed each frame. */
  moveX = 0;
  moveY = 0;
  throttle = 0;
  brake = 0;
  lookX = 0;
  lookY = 0;
  usingPad = false;

  /** Accumulated mouse drag since the camera last read it. */
  dragX = 0;
  dragY = 0;
  wheel = 0;
  private dragging = false;
  /** The drag this frame came from a touch (always turns the camera). */
  private touchLook = false;
  /** On-screen stick, -1..1 each way, +y forward. */
  stickX = 0;
  stickY = 0;
  /** A real key went down (the touch controls hide themselves). */
  onPhysicalKey: (() => void) | null = null;
  /** Set false while a menu wants raw keys (no game actions). */
  enabled = true;
  /** Presses of keys that do nothing in the game (the coach watches this). */
  unbound = 0;
  /** performance.now() of the last key, button or touch. */
  lastActive = 0;
  /** Raw key listeners for menus and photo mode. */
  onRawKey: ((code: string, down: boolean) => void) | null = null;

  constructor(private target: HTMLElement) {
    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.clear);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.clear();
    });
    target.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    target.addEventListener('wheel', this.onWheel, { passive: true });
    target.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private isTyping(e: Event): boolean {
    const el = e.target as HTMLElement | null;
    return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.isTyping(e)) return;
    if (SWALLOW.has(e.code)) e.preventDefault();
    this.onPhysicalKey?.();
    this.press(e.code, e.repeat);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.release(e.code);
  };

  private press(code: string, repeat: boolean): void {
    this.onRawKey?.(code, true);
    if (repeat) return;
    this.keys.add(code);
    this.lastActive = performance.now();
    if (!this.enabled && code !== 'Escape') return;
    const actions = CODE_TO_ACTIONS.get(code);
    if (!actions && !QUIET.test(code)) this.unbound++;
    if (actions) {
      for (const a of actions) {
        this.simQueue.add(a);
        this.uiQueue.add(a);
      }
    }
  }

  private release(code: string): void {
    this.keys.delete(code);
    this.onRawKey?.(code, false);
  }

  /** An on-screen button: behaves exactly like the key with this code. */
  virtualKey(code: string, down: boolean): void {
    if (down) {
      if (!this.keys.has(code)) this.press(code, false);
    } else if (this.keys.has(code)) this.release(code);
  }

  /** The on-screen stick (-1..1 each way, +y forward). */
  setStick(x: number, y: number): void {
    this.stickX = Math.max(-1, Math.min(1, x));
    this.stickY = Math.max(-1, Math.min(1, y));
  }

  /** A touch drag on the camera area, in CSS pixels. */
  addTouchLook(dx: number, dy: number): void {
    this.dragX += dx;
    this.dragY += dy;
    this.touchLook = true;
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button === 0 || e.button === 2) {
      this.dragging = true;
      try {
        this.target.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.dragging) return;
    this.dragX += e.movementX;
    this.dragY += e.movementY;
  };

  private onPointerUp = (): void => {
    this.dragging = false;
  };

  private onWheel = (e: WheelEvent): void => {
    this.wheel += Math.sign(e.deltaY);
  };

  /** Drop every held key and queued press (window blur, tab hidden, menus). */
  clear = (): void => {
    this.keys.clear();
    this.simQueue.clear();
    this.simStep.clear();
    this.uiQueue.clear();
    this.dragging = false;
    this.stickX = 0;
    this.stickY = 0;
  };

  /** True while any key bound to the action is held. */
  held(a: Action): boolean {
    if (!this.enabled && a !== 'pause') return false;
    if (this.padHeld.has(a)) return true;
    const codes = BINDINGS[a];
    for (let i = 0; i < codes.length; i++) if (this.keys.has(codes[i]!)) return true;
    return false;
  }

  /** Queue a press as if a key was tapped (tests and debug tools). */
  inject(a: Action): void {
    this.simQueue.add(a);
    this.uiQueue.add(a);
  }

  /** Raw key state, for photo mode and menus. */
  key(code: string): boolean {
    return this.keys.has(code);
  }

  /** Called at the start of each fixed step. */
  beginStep(): void {
    const t = this.simStep;
    t.clear();
    this.simStep = this.simQueue;
    this.simQueue = t;
  }

  /** Was the action pressed since the previous fixed step? */
  pressed(a: Action): boolean {
    return this.simStep.has(a);
  }

  /** Called once per rendered frame, before the interface reads taps. */
  beginFrame(): void {
    const t = this.uiFrame;
    t.clear();
    this.uiFrame = this.uiQueue;
    this.uiQueue = t;
    this.pollPad();

    const kx = (this.held('right') ? 1 : 0) - (this.held('left') ? 1 : 0);
    const ky = (this.held('up') ? 1 : 0) - (this.held('down') ? 1 : 0);
    const stick = this.enabled && (this.stickX !== 0 || this.stickY !== 0);
    if (this.usingPad && kx === 0 && ky === 0 && !stick) {
      // pad values already set in pollPad
    } else {
      this.moveX = Math.max(-1, Math.min(1, kx + (stick ? this.stickX : 0)));
      this.moveY = Math.max(-1, Math.min(1, ky + (stick ? this.stickY : 0)));
      this.throttle = this.held('up') ? 1 : 0;
      this.brake = this.held('down') ? 1 : 0;
      if (kx !== 0 || ky !== 0 || stick) this.usingPad = false;
    }
  }

  /** Was the action tapped this frame (interface use)? */
  tapped(a: Action): boolean {
    return this.uiFrame.has(a);
  }

  /** Consume a frame tap so a second reader does not also act on it. */
  consumeTap(a: Action): boolean {
    if (!this.uiFrame.has(a)) return false;
    this.uiFrame.delete(a);
    return true;
  }

  takeDrag(): { x: number; y: number; wheel: number; touch: boolean } {
    const r = { x: this.dragX, y: this.dragY, wheel: this.wheel, touch: this.touchLook };
    this.dragX = 0;
    this.dragY = 0;
    this.wheel = 0;
    this.touchLook = false;
    return r;
  }

  private pollPad(): void {
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    let pad: Gamepad | null = null;
    for (const p of pads) {
      if (p && p.connected && p.mapping === 'standard') {
        pad = p;
        break;
      }
    }
    const prev = this.padPrev;
    this.padPrev = this.padHeld;
    this.padHeld = prev;
    this.padHeld.clear();
    this.lookX = 0;
    this.lookY = 0;
    if (!pad) return;

    const dz = (v: number) => (Math.abs(v) < 0.15 ? 0 : (v - Math.sign(v) * 0.15) / 0.85);
    const ax = dz(pad.axes[0] ?? 0);
    const ay = dz(pad.axes[1] ?? 0);
    const rt = pad.buttons[7]?.value ?? 0;
    const lt = pad.buttons[6]?.value ?? 0;
    this.lookX = dz(pad.axes[2] ?? 0);
    this.lookY = dz(pad.axes[3] ?? 0);

    for (const [action, idx] of Object.entries(PAD) as [Action, number[]][]) {
      for (const i of idx) {
        if (pad.buttons[i]?.pressed) this.padHeld.add(action);
      }
    }
    const active = Math.abs(ax) + Math.abs(ay) + rt + lt > 0.05 || this.padHeld.size > 0;
    if (active) this.usingPad = true;
    if (this.usingPad) {
      this.moveX = ax;
      this.moveY = -ay;
      if (rt > 0.02 || lt > 0.02) {
        this.throttle = rt;
        this.brake = lt;
      } else {
        // Stick-only driving: forward on the stick accelerates.
        this.throttle = Math.max(0, -ay);
        this.brake = Math.max(0, ay);
      }
    }
    // Edge-detect pad buttons into the press queues.
    for (const a of this.padHeld) {
      if (!this.padPrev.has(a) && this.enabled) {
        this.simQueue.add(a);
        this.uiFrame.add(a);
      }
    }
  }
}
