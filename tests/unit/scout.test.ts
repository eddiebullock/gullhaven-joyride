// Scout, her second dog, on flat ground with a stand-in for her: he starts at
// her right (Biscuit has her left), slips off back along her path when his
// time is up, comes running up it to find her later, stays behind when she
// drives off, comes over when she walks past him, turns up out of her sight,
// and keeps still while the game is paused. Biscuit never leaves her.

import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { Dog, ROAM_NOTICE, SCOUT_LOOK } from '../../src/player/dog';
import type { Hero } from '../../src/player/hero';

const FOOT = 0.9;
const DT = 1 / 30;

function stand() {
  return {
    pos: new Vector3(0, FOOT, 0),
    renderPos: new Vector3(0, FOOT, 0),
    footOffset: FOOT,
    vel: new Vector3(),
    facing: 0,
    state: 'foot' as string,
    vehicle: null,
    chute: false,
    chuteReady: false,
    dancing: false,
  };
}
type Her = ReturnType<typeof stand>;

function make(roams: boolean, seen?: (x: number, y: number, z: number) => boolean) {
  const h = stand();
  const roamed: boolean[] = [];
  const dog = new Dog(
    {
      hero: h as unknown as Hero,
      groundAt: () => 0,
      heightAt: () => 0,
      seaLevel: null,
      bark: () => {},
      seen,
      haunt: () => new Vector3(600, 0, 600),
      onRoam: (away) => roamed.push(away),
    },
    roams ? { look: SCOUT_LOOK, heel: 1.9, side: -0.9, roams: true } : {},
  );
  return { h, dog, roamed };
}

/** She walks for `seconds` along a heading (0 is +z) at `speed`, the dog keeping up. */
function walk(h: Her, dog: Dog, seconds: number, heading: number, speed: number, each?: () => void): void {
  for (let t = 0; t < seconds; t += DT) {
    h.facing = heading;
    h.vel.set(Math.sin(heading) * speed, 0, Math.cos(heading) * speed);
    h.pos.x += h.vel.x * DT;
    h.pos.z += h.vel.z * DT;
    h.renderPos.copy(h.pos);
    dog.update(DT);
    each?.();
  }
  h.vel.set(0, 0, 0);
}

const gap = (h: Her, dog: Dog) => Math.hypot(dog.pos.x - h.pos.x, dog.pos.z - h.pos.z);

describe('Scout, the dog who comes and goes', () => {
  it('starts at her right while Biscuit has her left, and Biscuit never leaves', () => {
    const s = make(true);
    const b = make(false);
    walk(s.h, s.dog, 4, 0, 4);
    walk(b.h, b.dog, 4, 0, 4);
    // walking north (+z), her left is +x
    expect(s.dog.free).toBe('with');
    expect(s.dog.pos.x).toBeLessThan(s.h.pos.x - 0.3);
    expect(b.dog.pos.x).toBeGreaterThan(b.h.pos.x + 0.3);
    // ten minutes round a big square: Biscuit is at her heel the whole time
    let worst = 0;
    for (let lap = 0; lap < 40; lap++) walk(b.h, b.dog, 15, (lap % 4) * (Math.PI / 2), 4, () => (worst = Math.max(worst, gap(b.h, b.dog))));
    expect(b.dog.free).toBe('with');
    expect(worst).toBeLessThan(6);
  });

  it('slips off back along her path when his time is up, and is away exploring', () => {
    const { h, dog, roamed } = make(true);
    walk(h, dog, 4, 0, 4);
    dog.freeT = 0;
    let wide = 0;
    let off = 0;
    walk(h, dog, 20, 0, 4, () => {
      // her path is the line x = 0: once he has stepped onto it from her side he
      // keeps to it, so never goes through a wall she went round
      if (dog.free === 'off' && (off += DT) > 0.6) wide = Math.max(wide, Math.abs(dog.pos.x));
    });
    expect(roamed).toEqual([true]);
    expect(dog.free).toBe('about');
    expect(wide).toBeLessThan(0.8);
    expect(gap(h, dog)).toBeGreaterThan(18);
  });

  it('comes running up her path to find her when he has been away long enough', () => {
    const { h, dog, roamed } = make(true);
    walk(h, dog, 4, 0, 4);
    dog.freeT = 0;
    walk(h, dog, 20, 0, 4);
    expect(dog.free).toBe('about');
    dog.freeT = 0;
    const seen: string[] = [];
    let wide = 0;
    let caught = -1;
    let t = 0;
    walk(h, dog, 20, 0, 4, () => {
      t += DT;
      if (seen[seen.length - 1] !== dog.free) seen.push(dog.free);
      if (dog.free === 'back') wide = Math.max(wide, Math.abs(dog.pos.x));
      if (caught < 0 && dog.free === 'with') caught = t;
    });
    // straight away: she has walked far enough for him to start from a way back
    expect(seen).toEqual(['back', 'with']);
    expect(roamed).toEqual([true, false]);
    expect(wide).toBeLessThan(0.8);
    expect(caught).toBeGreaterThan(0);
    // once she has walked his distance back, he takes a few seconds to catch up
    expect(caught).toBeLessThan(14);
    expect(gap(h, dog)).toBeLessThan(4);
  });

  it('stays behind when she drives off, and comes over when she walks past him', () => {
    const { h, dog, roamed } = make(true);
    walk(h, dog, 3, 0, 4);
    const left = dog.pos.clone();
    h.state = 'driving';
    walk(h, dog, 10, Math.PI / 2, 12);
    expect(dog.free).toBe('about');
    expect(dog.root.visible).toBe(false);
    expect(Math.hypot(dog.pos.x - left.x, dog.pos.z - left.z)).toBeLessThan(2);
    // she gets out a long way off and walks back past where he is
    h.state = 'foot';
    dog.freeT = 999;
    walk(h, dog, 30, -Math.PI / 2, 4, () => {
      if (dog.free === 'about') expect(gap(h, dog)).toBeGreaterThan(ROAM_NOTICE - 1);
    });
    expect(dog.free).toBe('with');
    expect(roamed).toEqual([false]);
  });

  it('turns up out of her sight when he can', () => {
    // she sees everything within 25 m
    const { h, dog } = make(true, (x, _y, z) => Math.hypot(x - h.pos.x, z - h.pos.z) < 25);
    walk(h, dog, 4, 0, 4);
    dog.freeT = 0;
    walk(h, dog, 20, 0, 4);
    expect(dog.free).toBe('about');
    dog.freeT = 0;
    let first: number | null = null;
    walk(h, dog, 12, 0, 4, () => {
      if (first === null && dog.free === 'back') first = gap(h, dog);
    });
    expect(first).not.toBeNull();
    expect(first!).toBeGreaterThan(24);
  });

  it('keeps his plans while the game is paused', () => {
    const { h, dog } = make(true);
    walk(h, dog, 4, 0, 4);
    const before = dog.freeT;
    for (let i = 0; i < 30000; i++) dog.update(DT, 0);
    expect(dog.freeT).toBe(before);
    expect(dog.free).toBe('with');
  });
});
