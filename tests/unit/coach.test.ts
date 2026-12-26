import { describe, expect, it } from 'vitest';
import { Coach, type CoachView } from '../../src/ui/coach';

function setup() {
  const shown: number[] = [];
  const coach = new Coach({ showKeys: (s) => shown.push(s) });
  const view: CoachView = {
    active: true,
    touch: false,
    mode: 'foot',
    speed: 0,
    throttle: false,
    upsideDown: false,
    enterTapped: false,
    canEnter: false,
    explored: false,
    heat: 0,
    input: true,
    unbound: 0,
  };
  const run = (seconds: number, patch: Partial<CoachView> = {}) => {
    let tip = '';
    for (let t = 0; t < seconds; t += 0.1) tip = coach.update(0.1, { ...view, ...patch });
    return tip;
  };
  return { coach, view, shown, run };
}

describe('coach', () => {
  it('shows the keys the first time in each kind of vehicle, once', () => {
    const { shown, run } = setup();
    run(1);
    expect(shown).toEqual([]);
    run(1, { mode: 'plane' });
    expect(shown).toEqual([15]);
    run(1);
    run(1, { mode: 'plane' });
    expect(shown).toEqual([15]);
  });

  it('shows the keys after a long spell of nothing, but not over and over', () => {
    const { shown, run } = setup();
    run(20, { input: false });
    expect(shown).toEqual([]);
    run(6, { input: false });
    expect(shown).toEqual([12]);
    run(40, { input: false });
    expect(shown).toEqual([12]);
  });

  it('never counts idle time while a menu is open', () => {
    const { shown, run } = setup();
    run(60, { input: false, active: false });
    expect(shown).toEqual([]);
  });

  it('shows the keys when keys that do nothing are pressed', () => {
    const { coach, view, shown } = setup();
    coach.update(0.1, { ...view, unbound: 1 });
    coach.update(0.1, { ...view, unbound: 2 });
    expect(shown).toEqual([]);
    coach.update(0.1, { ...view, unbound: 3 });
    expect(shown).toEqual([15]);
  });

  it('forgets a stray key press after a few seconds', () => {
    const { coach, view, shown, run } = setup();
    coach.update(0.1, { ...view, unbound: 2 });
    run(6, { unbound: 2 });
    coach.update(0.1, { ...view, unbound: 3 });
    expect(shown).toEqual([]);
  });

  it('tells her about R when the car is stuck, then rests the tip', () => {
    const { run } = setup();
    const stuck = { mode: 'car' as const, throttle: true, speed: 0.2 };
    expect(run(2, stuck)).toBe('');
    expect(run(1, stuck)).toContain('<kbd>R</kbd>');
    expect(run(8, { mode: 'car' as const, speed: 10 })).toBe('');
    // stuck again soon after: no second tip yet
    expect(run(4, stuck)).toBe('');
  });

  it('counts an upturned car as stuck, and uses the touch words on a phone', () => {
    const { run } = setup();
    expect(run(3, { mode: 'car', upsideDown: true, touch: true })).toContain('<kbd>Reset</kbd>');
  });

  it('never calls a slow aircraft stuck', () => {
    const { run } = setup();
    expect(run(5, { mode: 'plane', throttle: true, speed: 0 })).toBe('');
  });

  it('explains getting in after F pressed three times with nothing near', () => {
    const { coach, view } = setup();
    coach.update(0.1, { ...view, enterTapped: true });
    coach.update(0.1, { ...view, enterTapped: true, canEnter: true });
    coach.update(0.1, { ...view, enterTapped: true });
    expect(coach.tip).toBe('');
    coach.update(0.1, { ...view, enterTapped: true });
    expect(coach.tip).toContain('<kbd>F</kbd>');
  });

  it('points out the rings after a few minutes without them, and helps a long chase', () => {
    const lost = setup();
    expect(lost.run(230)).toBe('');
    expect(lost.run(15)).toContain('ring');
    expect(setup().run(250, { explored: true })).toBe('');
    const { run } = setup();
    expect(run(40, { heat: 2 })).toBe('');
    expect(run(6, { heat: 2 })).toContain('police');
  });
});
