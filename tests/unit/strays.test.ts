// The strays on a made-up floor: they all find a home, they get out of the way
// of any car in time, walls stop them, petting makes friends that stay
// friends, a petted dog tags along, and a bang sends them running.

import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { HAUNTS, PET_TIME, Strays, type Stray, type StrayCar, type StraysFrame } from '../../src/world/strays';

/** Flat ground at 0, with a wall 3 m high where asked. */
function ground(wall?: { x0: number; x1: number; z0: number; z1: number }) {
  return (x: number, z: number, from: number): number | null => {
    if (wall && x > wall.x0 && x < wall.x1 && z > wall.z0 && z < wall.z1) return from < 3 ? from : 3;
    return 0;
  };
}

const make = (friends: number[] = [], wall?: Parameters<typeof ground>[0]) => new Strays({ groundAt: ground(wall), seaLevel: null, friends }, 7);

function frame(s: Stray | null, extra: Partial<StraysFrame> = {}): StraysFrame {
  const at = s ? s.pos : new Vector3();
  return {
    // far enough that she does not count, but the camera is right there
    hero: { x: at.x + 60, y: 0, z: at.z, facing: 0, speed: 0, onFoot: false },
    dog: null,
    cars: [],
    camera: { x: at.x, z: at.z },
    ...extra,
  };
}

function car(x: number, z: number, dirX: number, dirZ: number, speed: number) {
  const l = Math.hypot(dirX, dirZ);
  const fwd = new Vector3(dirX / l, 0, dirZ / l);
  return {
    active: true,
    phys: { pos: new Vector3(x, 0.5, z), vel: fwd.clone().multiplyScalar(speed), fwd, speed },
    spec: { body: [0.9, 0.36, 2.1] },
  } satisfies StrayCar;
}

describe('strays', () => {
  it('every haunt gets its cats and dogs, each with its own id and name', () => {
    const st = make();
    const want = HAUNTS.reduce((n, h) => n + h.cats + h.dogs, 0);
    expect(st.count).toBe(want);
    expect(new Set(st.all.map((s) => s.id)).size).toBe(want);
    expect(st.all.map((s) => s.id)).toEqual([...Array(want).keys()]);
    for (const kind of ['cat', 'dog'] as const) {
      const names = st.all.filter((s) => s.kind === kind).map((s) => s.name);
      expect(new Set(names).size, kind).toBe(names.length);
    }
    for (const s of st.all) expect(Math.hypot(s.pos.x - s.haunt.x, s.pos.z - s.haunt.z)).toBeLessThanOrEqual(s.haunt.r + 0.01);
  });

  it('no car ever runs one over, whatever the speed and line', () => {
    const dt = 1 / 60;
    let checked = 0;
    for (const speed of [8, 16, 24, 32]) {
      for (const offset of [0, 0.6, 1.2]) {
        const st = make();
        // a dog and a cat from different haunts, each with a car coming straight at it
        for (const s of [st.all.find((x) => x.kind === 'dog')!, st.all.find((x) => x.kind === 'cat')!]) {
          const c = car(s.pos.x - 45, s.pos.z + offset, 1, 0, speed);
          let inside = 0;
          for (let i = 0; i < 6 / dt; i++) {
            c.phys.pos.addScaledVector(c.phys.vel, dt);
            st.update(dt, frame(null, { cars: [c], camera: { x: c.phys.pos.x, z: c.phys.pos.z }, hero: { x: c.phys.pos.x, y: 0, z: c.phys.pos.z + 80, facing: 0, speed: 0, onFoot: false } }));
            const dx = s.pos.x - c.phys.pos.x;
            const dz = s.pos.z - c.phys.pos.z;
            if (Math.abs(dx) < 2.1 && Math.abs(dz) < 0.9 && s.pos.y < 1.2) inside++;
          }
          expect(inside, `${s.kind} at ${speed} m/s, ${offset} m off the line`).toBe(0);
          checked++;
        }
      }
    }
    expect(checked).toBe(24);
  });

  it('walls stop them, even running for it', () => {
    const probe = make();
    const s0 = probe.all[0]!;
    // a wall just east of the first stray, and a bang to its west
    const wall = { x0: s0.pos.x + 2, x1: s0.pos.x + 6, z0: s0.pos.z - 20, z1: s0.pos.z + 20 };
    const st = make([], wall);
    const s = st.all[0]!;
    expect(s.pos.x).toBeCloseTo(s0.pos.x, 5);
    st.scare(s.pos.x - 3, s.pos.z, 10);
    for (let i = 0; i < 240; i++) {
      st.update(1 / 60, frame(s));
      const inWall = s.pos.x > wall.x0 && s.pos.x < wall.x1 && s.pos.z > wall.z0 && s.pos.z < wall.z1;
      expect(inWall && s.pos.y < 3).toBe(false);
    }
  });

  it('petting makes a friend, once, and the save keeps it', () => {
    const st = make();
    const s = st.all.find((x) => x.kind === 'cat')!;
    const made: number[] = [];
    st.onFriend = (x, n) => made.push(x.id, n);
    // she stands a metre south of it, facing it
    const hx = s.pos.x;
    const hz = s.pos.z - 1;
    expect(st.label(s)).toBe(`the ${s.coatName} cat`);
    expect(st.petTarget(hx, 0, hz, 0)).toBe(s);
    // facing away, it is behind her
    expect(st.petTarget(hx, 0, hz, Math.PI)).toBeNull();
    st.pet(s, hx, hz, 0);
    expect(s.friend).toBe(true);
    expect(st.label(s)).toBe(s.name);
    st.pet(s, hx, hz, 0);
    expect(made).toEqual([s.id, 1]);
    expect(st.friends).toBe(1);
    const again = make([s.id]);
    expect(again.all.find((x) => x.id === s.id)!.friend).toBe(true);
    expect(again.friends).toBe(1);
  });

  it('a petted dog faces her just out of reach of her feet, and a cat stands across her', () => {
    const st = make();
    const turned = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
    for (const kind of ['dog', 'cat'] as const) {
      const s = st.all.find((x) => x.kind === kind)!;
      // she stands a metre south of it, facing north (+z); her left is +x
      const hero = { x: s.pos.x, y: 0, z: s.pos.z - 1, facing: 0, speed: 0, onFoot: true };
      st.pet(s, hero.x, hero.z, 0);
      for (let t = 0; t < PET_TIME; t += 1 / 60) st.update(1 / 60, { hero, dog: null, cars: [], camera: { x: hero.x, z: hero.z - 6 } });
      expect(s.state, kind).toBe('petted');
      const ahead = s.pos.z - hero.z;
      const left = s.pos.x - hero.x;
      if (kind === 'dog') {
        // its back feet are well in front of her, so its head is under her hand and not in her legs
        expect(ahead).toBeGreaterThan(0.7);
        expect(ahead).toBeLessThan(1.6);
        expect(Math.abs(left)).toBeLessThan(0.15);
        expect(turned(s.facing, Math.PI)).toBeLessThan(0.15);
      } else {
        // side-on in front of her, nose to her right, back feet to her left
        expect(ahead).toBeGreaterThan(0.4);
        expect(ahead).toBeLessThan(0.7);
        expect(left).toBeGreaterThan(0.1);
        expect(turned(s.facing, -Math.PI / 2)).toBeLessThan(0.15);
      }
    }
  });

  it('a petted dog tags along behind her, and goes home when she drives off', () => {
    const st = make();
    const d = st.all.find((x) => x.kind === 'dog')!;
    const hero = { x: d.pos.x, y: 0, z: d.pos.z - 1, facing: 0, speed: 0, onFoot: true };
    const f = (): StraysFrame => ({ hero, dog: null, cars: [], camera: { x: hero.x, z: hero.z - 6 } });
    st.pet(d, hero.x, hero.z, 0);
    for (let t = 0; t < PET_TIME + 0.6; t += 1 / 60) st.update(1 / 60, f());
    expect(d.state).toBe('follow');
    // she walks 30 m north at a jog
    hero.speed = 5;
    let worst = 0;
    for (let t = 0; t < 6; t += 1 / 60) {
      hero.z += 5 / 60;
      st.update(1 / 60, f());
      if (t > 2) worst = Math.max(worst, Math.hypot(d.pos.x - hero.x, d.pos.z - hero.z));
    }
    expect(d.state).toBe('follow');
    expect(worst).toBeLessThan(5);
    // behind her, not in front
    expect(d.pos.z).toBeLessThan(hero.z);
    hero.onFoot = false;
    st.update(1 / 60, f());
    expect(d.state).toBe('home');
  });

  it('with Scout at her right, a dog tagging along falls in behind him', () => {
    const behind = (rightTaken: boolean) => {
      const st = make();
      const d = st.all.find((x) => x.kind === 'dog')!;
      const hero = { x: d.pos.x, y: 0, z: d.pos.z - 1, facing: 0, speed: 0, onFoot: true };
      const f = (): StraysFrame => ({ hero, dog: null, cars: [], camera: { x: hero.x, z: hero.z - 6 }, rightTaken });
      st.pet(d, hero.x, hero.z, 0);
      for (let t = 0; t < PET_TIME + 0.6; t += 1 / 60) st.update(1 / 60, f());
      hero.speed = 4;
      for (let t = 0; t < 6; t += 1 / 60) {
        hero.z += 4 / 60;
        st.update(1 / 60, f());
      }
      expect(d.state).toBe('follow');
      return hero.z - d.pos.z;
    };
    expect(behind(true)).toBeGreaterThan(behind(false) + 0.6);
  });

  it('a bang sends everything near it running', () => {
    const st = make();
    const s = st.all[0]!;
    const before = s.pos.clone();
    st.scare(s.pos.x + 2, s.pos.z, 30);
    expect(s.state).toBe('flee');
    for (let i = 0; i < 90; i++) st.update(1 / 60, frame(s));
    expect(Math.hypot(s.pos.x - (before.x + 2), s.pos.z - before.z)).toBeGreaterThan(5);
  });

  it('cats that do not know her hiss at Biscuit; dogs go and sniff him', () => {
    const st = make();
    const c = st.all.find((x) => x.kind === 'cat')!;
    const sounds: string[] = [];
    st.onSound = (k) => sounds.push(k);
    const fr = (s: Stray): StraysFrame => ({
      hero: { x: s.pos.x + 4, y: 0, z: s.pos.z, facing: 0, speed: 0, onFoot: true },
      dog: { x: s.pos.x + 2, y: 0, z: s.pos.z },
      cars: [],
      camera: { x: s.pos.x, z: s.pos.z },
    });
    st.update(1 / 60, fr(c));
    expect(c.state).toBe('wary');
    expect(sounds).toContain('hiss');
    // with her crouched right by it, Biscuit at her side does not bother it
    const calm = make();
    const c2 = calm.all.find((x) => x.id === c.id)!;
    const at = c2.pos.clone();
    calm.update(1 / 60, { hero: { x: at.x, y: 0, z: at.z - 1, facing: 0, speed: 0, onFoot: true }, dog: { x: at.x - 0.8, y: 0, z: at.z - 1.6 }, cars: [], camera: { x: at.x, z: at.z } });
    expect(c2.state).not.toBe('wary');
    const st2 = make();
    const d2 = st2.all.find((x) => x.kind === 'dog')!;
    // she is too far for it to come to her first; Biscuit is 4 m off
    const her = { x: d2.pos.x + 12, y: 0, z: d2.pos.z, facing: 0, speed: 0, onFoot: true };
    const biscuit = { x: d2.pos.x + 4, y: 0, z: d2.pos.z };
    const fd = (): StraysFrame => ({ hero: her, dog: biscuit, cars: [], camera: { x: d2.pos.x, z: d2.pos.z } });
    st2.update(1 / 60, fd());
    expect(d2.state).toBe('sniff');
    for (let i = 0; i < 90; i++) st2.update(1 / 60, fd());
    expect(Math.hypot(d2.pos.x - biscuit.x, d2.pos.z - biscuit.z)).toBeLessThan(1.3);
  });
});
