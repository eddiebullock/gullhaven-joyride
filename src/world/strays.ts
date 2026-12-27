// Strays: the town's cats and dogs. Each has a haunt (the Old Market, the
// docks, the beach, Gull Park, the ship's deck...) and pads about it: wanders,
// sits, lies down in the sun, sniffs about. Cats hop up onto low walls; dogs
// keep to the ground. Every car is watched, and a stray in its way gets out of
// it in time, leaping clear at the last moment if it must: nothing here is ever
// hurt. Gunfire and explosions send them running, and they come home after.
//
// Smal can pet any of them (E, close up): the first time makes a friend, which
// is saved and worth some XP. A dog she has petted tags along with her for a
// while, behind her on the other side from Biscuit. Strange dogs come over to
// say hello to her and to sniff noses with Biscuit; cats that do not know her
// yet arch and hiss at him and stalk off.
//
// Five instanced meshes draw them all (cat bodies, dog bodies, legs, tails,
// eyes and noses), and only the ones near the camera: away from every haunt
// they cost nothing.

import { Euler, Group, InstancedMesh, Matrix4, Quaternion, Vector3, Color, type BufferGeometry } from 'three';
import { Rng } from '../core/rng';
import { GeoBuilder } from './geo';
import { AIRFIELD, CAMP, GULL_PARK, LANDMARKS, SHIP } from './layout';
import { worldMaterial } from './materials';

export type StrayKind = 'cat' | 'dog';

export interface Haunt {
  name: string;
  x: number;
  z: number;
  r: number;
  cats: number;
  dogs: number;
  /** Cast down from here to find its floor (a deck), else from high up. */
  from?: number;
}

const L = LANDMARKS;

/** Where they live. Ids follow this order, so add new haunts at the end. */
export const HAUNTS: readonly Haunt[] = [
  { name: 'the Old Market', x: L.market.x, z: L.market.z, r: 16, cats: 3, dogs: 0 },
  { name: 'the Steps', x: L.steps.x, z: L.steps.z, r: 10, cats: 2, dogs: 0 },
  { name: 'the front', x: L.front.x, z: L.front.z + 10, r: 12, cats: 1, dogs: 1 },
  { name: 'the beach', x: L.beach.x, z: L.beach.z + 10, r: 16, cats: 0, dogs: 2 },
  { name: 'the pier', x: L.pierEnd.x, z: L.pierEnd.z - 4, r: 5, cats: 1, dogs: 0, from: 12 },
  { name: 'the docks', x: L.docks.x, z: L.docks.z, r: 14, cats: 2, dogs: 1 },
  { name: 'the Big Biscuit', x: 236, z: (SHIP.z0 + SHIP.ramp.z1) / 2 + 1, r: 7, cats: 1, dogs: 0, from: SHIP.deck + 1.5 },
  { name: 'the lighthouse', x: L.lighthouse.x + 12, z: L.lighthouse.z - 6, r: 8, cats: 1, dogs: 0 },
  { name: 'the airfield', x: (AIRFIELD.apron.x0 + AIRFIELD.apron.x1) / 2, z: (AIRFIELD.apron.z0 + AIRFIELD.apron.z1) / 2, r: 20, cats: 0, dogs: 1 },
  { name: 'the Downs', x: L.downs.x, z: L.downs.z, r: 16, cats: 0, dogs: 1 },
  { name: 'Gull Park', x: (GULL_PARK.x0 + GULL_PARK.x1) / 2, z: (GULL_PARK.z0 + GULL_PARK.z1) / 2, r: 20, cats: 1, dogs: 2 },
  { name: 'downtown', x: L.highwater.x, z: L.highwater.z, r: 14, cats: 2, dogs: 0 },
  { name: 'the Waterfront', x: L.waterfront.x, z: L.waterfront.z, r: 14, cats: 1, dogs: 1 },
  { name: 'Camp Kittiwake', x: CAMP.gate.x + 40, z: CAMP.gate.z, r: 12, cats: 0, dogs: 1 },
];

const CAT_NAMES = ['Pickle', 'Sprat', 'Kipper', 'Toffee', 'Smudge', 'Winkle', 'Barnacle', 'Sardine', 'Crumpet', 'Mackerel', 'Cockle', 'Fudge', 'Mittens', 'Haddock', 'Pilchard', 'Nutmeg'];
const DOG_NAMES = ['Scampi', 'Bramble', 'Nugget', 'Pudding', 'Dumpling', 'Basil', 'Muffin', 'Wellington', 'Tug', 'Sarge', 'Crouton', 'Pip'];
const CAT_COATS: [number, string][] = [
  [0xd98a3d, 'ginger'],
  [0x2b2b31, 'black'],
  [0x8f939b, 'grey'],
  [0xefebe3, 'white'],
  [0x7a5a3e, 'tabby'],
  [0xe6cfa0, 'cream'],
];
const DOG_COATS: [number, string][] = [
  [0x2c2c31, 'black'],
  [0x7c5434, 'brown'],
  [0xc9a46c, 'sandy'],
  [0xeeeae2, 'white'],
  [0x9b9ba0, 'grey'],
  [0xa3582e, 'russet'],
];

type State = 'idle' | 'walk' | 'sit' | 'lie' | 'flee' | 'leap' | 'greet' | 'follow' | 'petted' | 'rub' | 'sniff' | 'wary' | 'home';

export interface Stray {
  readonly id: number;
  readonly kind: StrayKind;
  readonly name: string;
  /** 'ginger', 'sandy'... */
  readonly coatName: string;
  readonly coat: number;
  readonly scale: number;
  readonly haunt: Haunt;
  /** The floor of its haunt (its centre), for keeping to that level. */
  readonly floor: number;
  readonly home: Vector3;
  readonly pos: Vector3;
  readonly vel: Vector3;
  facing: number;
  state: State;
  /** Time in the state, and how long it lasts. */
  t: number;
  dur: number;
  target: Vector3;
  /** Which way it faces while she pets it: at her (a dog), or side-on across her (a cat). */
  petAim: number;
  airborne: boolean;
  friend: boolean;
  /** Seconds before it reacts to her or Biscuit again. */
  cool: number;
  sniffCool: number;
  stuck: number;
  // pose
  gait: number;
  sit: number;
  lie: number;
  arch: number;
  wag: number;
  nose: number;
  /** For leaps and drops. */
  vy: number;
}

export interface StrayCar {
  readonly active: boolean;
  readonly phys: { readonly pos: Vector3; readonly vel: Vector3; readonly fwd: Vector3; readonly speed: number };
  readonly spec: { readonly body: readonly number[] };
}

export type StraySound = 'meow' | 'purr' | 'hiss' | 'woof';

export interface StraysCtx {
  /** The first floor going down from a height (roofs, decks, the pier), or null. */
  groundAt(x: number, z: number, from: number): number | null;
  seaLevel: number | null;
  /** Ids of strays she has made friends with (kept in the save). */
  friends: readonly number[];
}

/** What a frame needs to know about her, Biscuit and the traffic. */
export interface StraysFrame {
  /** Her feet, on foot or not. */
  hero: { x: number; y: number; z: number; facing: number; speed: number; onFoot: boolean };
  /** Biscuit, when he is down on the ground beside her. */
  dog: { x: number; y: number; z: number } | null;
  cars: readonly StrayCar[];
  /** The camera, for what to draw. */
  camera: { x: number; z: number };
  /** Scout is at her right: dogs tagging along fall in behind him. */
  rightTaken?: boolean;
}

/** How close she has to be to pet one. */
export const PET_REACH = 1.7;
/** How long petting lasts. */
export const PET_TIME = 1.8;
/** Only these near the camera are drawn. */
const DRAW_R = 150;
/** And only these near her or the camera think. */
const THINK_R = 170;
const MAX_FOLLOW = 3;
/** Jumping up and dropping down. */
const CLIMB = { cat: 1.35, dog: 0.5 } as const;
const DROP = { cat: 3.2, dog: 1.7 } as const;
const WALK = { cat: 0.85, dog: 1.25 } as const;
const RUN = { cat: 8.5, dog: 9 } as const;
const HIP_Y = { cat: 0.21, dog: 0.33 } as const;
const BODY_L = { cat: 0.36, dog: 0.42 } as const;
const LEG_L = { cat: 0.2, dog: 0.31 } as const;
const LEG_W = { cat: 0.045, dog: 0.07 } as const;
const GRAVITY = 26;

const _m = new Matrix4();
const _r = new Matrix4();
const _h = new Matrix4();
const _t = new Matrix4();
const _q = new Quaternion();
const _e = new Euler(0, 0, 0, 'YXZ');
const _v = new Vector3();
const _s = new Vector3();
const _c = new Color();
const _c2 = new Color();
const _one = new Vector3(1, 1, 1);

const WHITE = 0xffffff;

/** Colour of a part: the coat, a paler or darker shade of it, or its own. */
type Tone = 'coat' | 'pale' | 'shade' | number;
/** A fixed part in the frame of the back hips (+z forward): centre, size, tone, roll. */
type Part = [x: number, y: number, z: number, sx: number, sy: number, sz: number, tone: Tone, roll?: number];

const EYE_CAT = 0xc9dc4a;
const NOSE_CAT = 0x4a3030;
const DARK = 0x18181b;

/** A cat: slim, a pale belly and muzzle, ears as two little diamonds half sunk in its head. */
const CAT_PARTS: Part[] = [
  [0, 0.02, 0.17, 0.15, 0.14, 0.46, 'coat'],
  [0, -0.045, 0.19, 0.12, 0.04, 0.34, 'pale'],
  [0, 0.13, 0.45, 0.15, 0.13, 0.13, 'coat'],
  [0, 0.1, 0.52, 0.075, 0.05, 0.035, 'pale'],
  [-0.045, 0.19, 0.44, 0.06, 0.06, 0.025, 'shade', Math.PI / 4],
  [0.045, 0.19, 0.44, 0.06, 0.06, 0.025, 'shade', Math.PI / 4],
  [-0.033, 0.145, 0.516, 0.024, 0.022, 0.01, EYE_CAT],
  [0.033, 0.145, 0.516, 0.024, 0.022, 0.01, EYE_CAT],
  [0, 0.115, 0.539, 0.02, 0.014, 0.01, NOSE_CAT],
];

/** A dog: boxy like Biscuit, a pale chest and muzzle, ears that hang. */
const DOG_PARTS: Part[] = [
  [0, 0.05, 0.21, 0.24, 0.22, 0.56, 'coat'],
  [0, -0.03, 0.44, 0.19, 0.14, 0.1, 'pale'],
  [0, 0.22, 0.56, 0.18, 0.18, 0.2, 'coat'],
  [0, 0.165, 0.69, 0.11, 0.1, 0.12, 'pale'],
  [-0.105, 0.19, 0.54, 0.035, 0.15, 0.08, 'shade'],
  [0.105, 0.19, 0.54, 0.035, 0.15, 0.08, 'shade'],
  [-0.05, 0.26, 0.662, 0.03, 0.026, 0.012, DARK],
  [0.05, 0.26, 0.662, 0.03, 0.026, 0.012, DARK],
  [0, 0.205, 0.752, 0.045, 0.035, 0.02, DARK],
];

/** Boxes per stray: its parts, four legs and a tail. */
const PER = Math.max(CAT_PARTS.length, DOG_PARTS.length) + 5;

/** The one shape every part is drawn from. */
function cubeGeo(): BufferGeometry {
  const b = new GeoBuilder();
  b.box(0, 0, 0, 1, 1, 1, WHITE);
  return b.build();
}

const _pale = new Color();
const _shade = new Color();
const _white = new Color(WHITE);

const angleTo = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

export class Strays {
  readonly root = new Group();
  readonly all: Stray[] = [];
  /** Every box of every stray: one draw call. */
  private mesh: InstancedMesh;
  private drawnN = 0;
  private rng: Rng;
  private time = 0;
  private hero: StraysFrame['hero'] = { x: 0, y: 0, z: 0, facing: 0, speed: 0, onFoot: false };
  private biscuit: StraysFrame['dog'] = null;
  private rightTaken = false;
  /** A stray made a sound (game plays it, by distance). */
  onSound: (kind: StraySound, s: Stray) => void = () => {};
  /** She made a new friend: how many she has now. */
  onFriend: (s: Stray, friends: number) => void = () => {};

  constructor(
    private ctx: StraysCtx,
    seed: number,
  ) {
    this.rng = new Rng(seed);
    const rng = this.rng;
    let id = 0;
    let cats = 0;
    let dogs = 0;
    for (const h of HAUNTS) {
      const floor = this.ctx.groundAt(h.x, h.z, h.from ?? 400);
      const kinds: StrayKind[] = [...Array<StrayKind>(h.cats).fill('cat'), ...Array<StrayKind>(h.dogs).fill('dog')];
      for (const kind of kinds) {
        const myId = id++;
        const n = kind === 'cat' ? cats++ : dogs++;
        if (floor === null) continue;
        const spot = this.findSpot(h, floor, kind, 60);
        if (!spot) continue;
        const coats = kind === 'cat' ? CAT_COATS : DOG_COATS;
        const [coat, coatName] = coats[(n * 5 + myId) % coats.length]!;
        const names = kind === 'cat' ? CAT_NAMES : DOG_NAMES;
        const s: Stray = {
          id: myId,
          kind,
          name: names[n % names.length]!,
          coatName,
          coat,
          scale: kind === 'cat' ? 0.92 + rng.next() * 0.2 : 0.8 + rng.next() * 0.5,
          haunt: h,
          floor,
          home: spot.clone(),
          pos: spot.clone(),
          vel: new Vector3(),
          facing: rng.next() * Math.PI * 2,
          state: rng.next() < 0.5 ? 'lie' : 'sit',
          t: 0,
          dur: 2 + rng.next() * 8,
          target: spot.clone(),
          petAim: 0,
          airborne: false,
          friend: this.ctx.friends.includes(myId),
          cool: 0,
          sniffCool: 0,
          stuck: 0,
          gait: rng.next() * 6,
          sit: 0,
          lie: 0,
          arch: 0,
          wag: 0,
          nose: 0,
          vy: 0,
        };
        s.sit = s.state === 'sit' ? 1 : 0;
        s.lie = s.state === 'lie' ? 1 : 0;
        this.all.push(s);
      }
    }
    this.mesh = new InstancedMesh(cubeGeo(), worldMaterial(), Math.max(1, this.all.length * PER));
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.castShadow = true;
    // colours are set per instance as they are drawn
    this.mesh.setColorAt(0, _c.setHex(WHITE));
    this.root.add(this.mesh);
    this.root.name = 'strays';
  }

  get count(): number {
    return this.all.length;
  }

  get friends(): number {
    let n = 0;
    for (const s of this.all) if (s.friend) n++;
    return n;
  }

  /**
   * Somewhere a roaming dog might nose about: near a stray dog's spot at one
   * of the haunts down on the ground, a little towards the middle of it.
   */
  roamSpot(): Vector3 | null {
    const dogs = this.all.filter((s) => s.kind === 'dog' && s.haunt.from === undefined);
    const s = dogs[Math.floor(Math.random() * dogs.length)];
    if (!s) return null;
    const p = s.home.clone();
    const dx = s.haunt.x - p.x;
    const dz = s.haunt.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d > 1.5) {
      p.x += (dx / d) * 1.2;
      p.z += (dz / d) * 1.2;
    }
    return p;
  }

  /** Strays drawn this frame (tests, perf). */
  get drawn(): number {
    return this.drawnN;
  }

  /** A free spot in a haunt on the same floor as its centre, with room round it. */
  private findSpot(h: Haunt, floor: number, kind: StrayKind, tries: number): Vector3 | null {
    for (let k = 0; k < tries; k++) {
      const a = this.rng.next() * Math.PI * 2;
      const r = Math.sqrt(this.rng.next()) * h.r;
      const x = h.x + Math.cos(a) * r;
      const z = h.z + Math.sin(a) * r;
      const g = this.groundY(x, z, floor + 2.5);
      if (g === null || Math.abs(g - floor) > (kind === 'cat' ? 1.5 : 0.8)) continue;
      // level ground a body length round it (not the foot of a wall or a kerb's edge)
      let flat = true;
      for (const [dx, dz] of [
        [0.6, 0],
        [-0.6, 0],
        [0, 0.6],
        [0, -0.6],
      ] as const) {
        const g2 = this.groundY(x + dx, z + dz, g + 1.5);
        if (g2 === null || Math.abs(g2 - g) > 0.2) flat = false;
      }
      if (!flat) continue;
      if (this.all.some((o) => Math.hypot(o.pos.x - x, o.pos.z - z) < 2.5)) continue;
      return new Vector3(x, g, z);
    }
    return null;
  }

  /** The floor under a point, or null for the sea, the edge of the world or the inside of a wall. */
  private groundY(x: number, z: number, from: number): number | null {
    const g = this.ctx.groundAt(x, z, from);
    if (g === null) return null;
    const sea = this.ctx.seaLevel;
    if (sea !== null && g < sea + 0.15) return null;
    // the ray started inside something solid
    if (g > from - 0.02) return null;
    return g;
  }

  // ---- what she does to them ------------------------------------------------

  /** The stray she would pet from where she stands, if any. */
  petTarget(x: number, y: number, z: number, facing: number): Stray | null {
    let best: Stray | null = null;
    let bestD = Infinity;
    for (const s of this.all) {
      if (s.state === 'flee' || s.state === 'leap' || s.airborne) continue;
      const dx = s.pos.x - x;
      const dz = s.pos.z - z;
      const d = Math.hypot(dx, dz);
      if (d > PET_REACH || Math.abs(s.pos.y - y) > 0.9) continue;
      // in front of her, or right at her feet
      const off = Math.abs(angleTo(facing, Math.atan2(dx, dz)));
      if (off > 1.75 && d > 0.9) continue;
      const score = d + off * 0.3;
      if (score < bestD) {
        bestD = score;
        best = s;
      }
    }
    return best;
  }

  /** "Pet the ginger cat", or its name once it is a friend. */
  label(s: Stray): string {
    return s.friend ? s.name : `the ${s.coatName} ${s.kind}`;
  }

  /** She pets it: it settles in front of her, and the first time it becomes a friend. */
  pet(s: Stray, x: number, z: number, facing: number): void {
    // its position is its back feet: a dog faces her with its head under her hand,
    // a cat stands side-on with its middle there
    const sx = Math.sin(facing);
    const sz = Math.cos(facing);
    if (s.kind === 'dog') {
      const d = 0.4 + (BODY_L.dog + 0.3) * s.scale;
      s.target.set(x + sx * d, s.pos.y, z + sz * d);
      s.petAim = facing + Math.PI;
    } else {
      const half = (BODY_L.cat / 2 + 0.05) * s.scale;
      // side-on, facing her right: its back end is to her left
      s.target.set(x + sx * 0.55 + sz * half, s.pos.y, z + sz * 0.55 - sx * half);
      s.petAim = facing - Math.PI / 2;
    }
    this.setState(s, 'petted', PET_TIME + 0.4);
    s.vel.set(0, 0, 0);
    this.onSound(s.kind === 'cat' ? 'purr' : 'woof', s);
    if (!s.friend) {
      s.friend = true;
      this.onFriend(s, this.friends);
    }
  }

  /** Everything within r runs from a bang. */
  scare(x: number, z: number, r: number): void {
    for (const s of this.all) {
      const d = Math.hypot(s.pos.x - x, s.pos.z - z);
      if (d > r) continue;
      if (s.state === 'leap') continue;
      this.flee(s, x, z, 3 + Math.random() * 2);
    }
  }

  // ---- the loop -------------------------------------------------------------

  update(dt: number, f: StraysFrame): void {
    if (dt <= 0) return;
    dt = Math.min(dt, 0.1);
    this.time += dt;
    this.hero = f.hero;
    this.biscuit = f.dog;
    this.rightTaken = f.rightTaken ?? false;
    let followers = 0;
    for (const s of this.all) if (s.state === 'follow') followers++;
    for (const s of this.all) {
      const near = Math.hypot(s.pos.x - f.hero.x, s.pos.z - f.hero.z) < THINK_R || Math.hypot(s.pos.x - f.camera.x, s.pos.z - f.camera.z) < THINK_R;
      if (!near) {
        // out of everyone's way: back home and asleep
        if (s.state !== 'lie' && s.state !== 'sit') {
          s.pos.copy(s.home);
          s.vel.set(0, 0, 0);
          s.airborne = false;
          this.setState(s, 'lie', 5);
        }
        continue;
      }
      this.think(s, dt, f, followers);
      this.move(s, dt);
    }
    this.draw(dt, f.camera);
  }

  private setState(s: Stray, state: State, dur: number): void {
    s.state = state;
    s.t = 0;
    s.dur = dur;
  }

  private flee(s: Stray, fromX: number, fromZ: number, dur: number): void {
    let a = Math.atan2(s.pos.x - fromX, s.pos.z - fromZ);
    if (!Number.isFinite(a)) a = Math.random() * Math.PI * 2;
    const run = 7 + Math.random() * 4;
    s.target.set(s.pos.x + Math.sin(a) * run, s.pos.y, s.pos.z + Math.cos(a) * run);
    this.setState(s, 'flee', dur);
    s.cool = 6;
    if (Math.random() < 0.6) this.onSound(s.kind === 'cat' ? 'hiss' : 'woof', s);
  }

  /** Out of the way of a car, sideways off its line, now. */
  private dodge(s: Stray, c: StrayCar, leap: boolean): void {
    const f = c.phys.fwd;
    const fl = Math.hypot(f.x, f.z) || 1;
    const fx = f.x / fl;
    const fz = f.z / fl;
    const dx = s.pos.x - c.phys.pos.x;
    const dz = s.pos.z - c.phys.pos.z;
    // which side of its line the stray is on (straight ahead: either)
    let side = dx * fz - dz * fx;
    if (Math.abs(side) < 0.05) side = s.id % 2 ? 1 : -1;
    const sx = fz * Math.sign(side);
    const sz = -fx * Math.sign(side);
    if (leap) {
      const sp = 7.5;
      s.vel.set(sx * sp + c.phys.vel.x * 0.25, 0, sz * sp + c.phys.vel.z * 0.25);
      s.vy = 5.2;
      s.airborne = true;
      this.setState(s, 'leap', 1.2);
      s.cool = 6;
      this.onSound(s.kind === 'cat' ? 'hiss' : 'woof', s);
      return;
    }
    const run = 5 + Math.random() * 3;
    s.target.set(s.pos.x + sx * run, s.pos.y, s.pos.z + sz * run);
    if (s.state !== 'flee' || s.t > 0.4) this.setState(s, 'flee', 1.5 + Math.random());
    s.cool = 6;
  }

  private watchCars(s: Stray, cars: readonly StrayCar[]): boolean {
    for (const c of cars) {
      if (!c.active) continue;
      const p = c.phys.pos;
      const dx = s.pos.x - p.x;
      const dz = s.pos.z - p.z;
      if (Math.abs(dx) > 45 || Math.abs(dz) > 45) continue;
      const dy = s.pos.y - p.y;
      if (dy < -2.5 || dy > 2) continue;
      const f = c.phys.fwd;
      const fl = Math.hypot(f.x, f.z) || 1;
      const fx = f.x / fl;
      const fz = f.z / fl;
      // where it is along the car's line and how far off it
      const v = c.phys.vel;
      const back = v.x * fx + v.z * fz < 0;
      const along = (dx * fx + dz * fz) * (back ? -1 : 1);
      const side = Math.abs(dx * fz - dz * fx);
      const hw = (c.spec.body[0] ?? 1) + 0.25;
      const hl = (c.spec.body[2] ?? 2.2) + 0.25;
      const speed = Math.hypot(v.x, v.z);
      if (speed < 1.5) {
        // parked or crawling: just keep out from under it
        if (Math.abs(along) < hl && side < hw && s.state !== 'leap') {
          const sx = (dx * fz - dz * fx >= 0 ? 1 : -1) * fz;
          const sz = (dx * fz - dz * fx >= 0 ? 1 : -1) * -fx;
          s.pos.x += sx * (hw - side + 0.05);
          s.pos.z += sz * (hw - side + 0.05);
        }
        continue;
      }
      if (side > hw + 2.2 || along < -hl || along > hl + speed * 1.3 + 3) continue;
      // about to be under it: jump clear
      if (s.state === 'leap') return true;
      if (along < hl + Math.max(1, speed * 0.25) && side < hw + 0.4) {
        this.dodge(s, c, true);
        return true;
      }
      this.dodge(s, c, false);
      return true;
    }
    return false;
  }

  private think(s: Stray, dt: number, f: StraysFrame, followers: number): void {
    s.t += dt;
    s.cool = Math.max(0, s.cool - dt);
    s.sniffCool = Math.max(0, s.sniffCool - dt);
    if (this.watchCars(s, f.cars)) return;
    if (s.state === 'leap') {
      if (!s.airborne && s.t > 0.2) {
        s.vel.set(0, 0, 0);
        this.setState(s, 'flee', 1.2);
        s.target.copy(s.pos);
      }
      return;
    }
    const h = f.hero;
    const dh = Math.hypot(h.x - s.pos.x, h.z - s.pos.z);
    const herLevel = Math.abs(h.y - s.pos.y) < 1.2;
    const fromHaunt = Math.hypot(s.pos.x - s.haunt.x, s.pos.z - s.haunt.z);

    switch (s.state) {
      case 'flee':
        if (s.t > s.dur) this.setState(s, fromHaunt > s.haunt.r + 4 ? 'home' : 'idle', 1 + Math.random() * 2);
        return;
      case 'petted':
        if (s.t > s.dur) {
          if (s.kind === 'dog' && followers < MAX_FOLLOW) this.setState(s, 'follow', 60 + Math.random() * 40);
          else if (s.kind === 'cat') this.setState(s, 'rub', 4 + Math.random() * 2);
          else this.setState(s, 'sit', 4);
        }
        return;
      case 'follow':
        // tags along until she drives off, outruns it, or it has had enough
        if (!h.onFoot || dh > 32 || s.t > s.dur || Math.hypot(h.x - s.haunt.x, h.z - s.haunt.z) > 260) {
          this.setState(s, 'home', 1);
          if (dh < 40) this.onSound('woof', s);
        }
        return;
      case 'rub':
        if (s.t > s.dur || dh > 3 || !h.onFoot) this.setState(s, 'sit', 3 + Math.random() * 3);
        return;
      case 'greet':
        if (s.t > s.dur || dh > 9 || !h.onFoot) {
          s.cool = 12;
          this.setState(s, 'walk', 0);
          this.wanderTarget(s);
        }
        return;
      case 'sniff':
        if (s.t > s.dur || !f.dog) {
          this.setState(s, 'walk', 0);
          this.wanderTarget(s);
        }
        return;
      case 'wary':
        if (s.t > 0.9) {
          if (f.dog) this.flee(s, f.dog.x, f.dog.z, 2.5);
          else this.setState(s, 'idle', 2);
        }
        return;
      default:
        break;
    }

    // calm states: idle, walk, sit, lie, home -- but first, her and Biscuit
    if (s.cool <= 0 && h.onFoot && herLevel) {
      if (s.kind === 'cat' && !s.friend && dh < 4.5 && h.speed > 9) {
        // a girl sprinting at it: off
        this.flee(s, h.x, h.z, 2.5);
        return;
      }
      if (s.kind === 'dog' && dh < 7 && h.speed < 8 && s.state !== 'home') {
        // a strange dog trots up to say hello
        this.setState(s, 'greet', 6 + Math.random() * 4);
        if (Math.random() < 0.5) this.onSound('woof', s);
        return;
      }
    }
    if (f.dog && h.onFoot) {
      const dd = Math.hypot(f.dog.x - s.pos.x, f.dog.z - s.pos.z);
      if (s.kind === 'dog' && s.sniffCool <= 0 && dd < 6) {
        s.sniffCool = 40;
        this.setState(s, 'sniff', 3 + Math.random() * 2);
        return;
      }
      // (with her right there it is her it watches, not him)
      if (s.kind === 'cat' && !s.friend && s.cool <= 0 && dd < 3.5 && dh > 3) {
        s.cool = 10;
        this.setState(s, 'wary', 1);
        this.onSound('hiss', s);
        return;
      }
    }

    if (s.state === 'home') {
      if (Math.hypot(s.pos.x - s.home.x, s.pos.z - s.home.z) < 1) this.setState(s, 'sit', 3);
      else if (s.t > 40) {
        // still not home: if she is not watching, it slips back the rest of the way
        if (dh > 40) s.pos.copy(s.home);
        this.setState(s, 'sit', 3);
      }
      return;
    }
    if (s.state === 'walk') {
      if (Math.hypot(s.target.x - s.pos.x, s.target.z - s.pos.z) < 0.4 || s.t > 25 || s.stuck > 1.5) this.rest(s);
      return;
    }
    if (s.t > s.dur) {
      // a stroll, or a sit, or a nap
      if (this.rng.next() < 0.6) {
        this.setState(s, 'walk', 0);
        this.wanderTarget(s);
      } else this.rest(s);
    }
    // the odd meow at her when she is about
    if (s.kind === 'cat' && dh < 9 && this.rng.next() < dt * 0.04) this.onSound('meow', s);
  }

  private rest(s: Stray): void {
    const r = this.rng.next();
    if (r < 0.35) this.setState(s, 'idle', 2 + this.rng.next() * 4);
    else if (r < 0.7) this.setState(s, 'sit', 4 + this.rng.next() * 8);
    else this.setState(s, 'lie', 8 + this.rng.next() * 14);
  }

  private wanderTarget(s: Stray): void {
    const h = s.haunt;
    for (let k = 0; k < 6; k++) {
      const a = this.rng.next() * Math.PI * 2;
      const r = Math.sqrt(this.rng.next()) * h.r;
      const x = h.x + Math.cos(a) * r;
      const z = h.z + Math.sin(a) * r;
      const g = this.groundY(x, z, s.floor + 2.5);
      if (g === null || Math.abs(g - s.floor) > (s.kind === 'cat' ? 1.5 : 0.8)) continue;
      s.target.set(x, g, z);
      s.stuck = 0;
      return;
    }
    s.target.copy(s.home);
    s.stuck = 0;
  }

  /** Where it is heading this step, and how fast. */
  private goal(s: Stray, out: Vector3): number {
    const h = this.hero;
    switch (s.state) {
      case 'walk':
        out.copy(s.target);
        return WALK[s.kind] * s.scale;
      case 'home':
        out.copy(s.home);
        return WALK[s.kind] * 2.2;
      case 'flee':
        out.copy(s.target);
        return RUN[s.kind];
      case 'greet': {
        // in front of her, a little to one side
        const a = h.facing + (s.id % 2 ? 0.5 : -0.5);
        out.set(h.x + Math.sin(a) * 1.15, h.y, h.z + Math.cos(a) * 1.15);
        return Math.max(4, h.speed * 1.1);
      }
      case 'follow': {
        // behind her to the right (Biscuit has the left), one behind another, and behind Scout
        let rank = this.rightTaken ? 1 : 0;
        for (const o of this.all) if (o.state === 'follow' && o.id < s.id) rank++;
        const back = 1.6 + rank * 1.1;
        const side = -0.9 - rank * 0.25;
        out.set(h.x - Math.sin(h.facing) * back + Math.cos(h.facing) * side, h.y, h.z - Math.cos(h.facing) * back - Math.sin(h.facing) * side);
        const d = Math.hypot(out.x - s.pos.x, out.z - s.pos.z);
        return Math.min(RUN.dog, Math.max(2.5, h.speed * 1.1 + d * 1.2));
      }
      case 'sniff': {
        // nose to nose with Biscuit
        const b = this.biscuit;
        if (!b) return 0;
        const d = Math.hypot(s.pos.x - b.x, s.pos.z - b.z) || 1;
        out.set(b.x + ((s.pos.x - b.x) / d) * 0.75, b.y, b.z + ((s.pos.z - b.z) / d) * 0.75);
        return 2.5;
      }
      case 'wary':
        return 0;
      case 'petted':
        out.copy(s.target);
        return 2.5;
      case 'rub': {
        // round and round her ankles
        const a = this.time * 1.6 + s.id;
        out.set(h.x + Math.sin(a) * 0.55, h.y, h.z + Math.cos(a) * 0.55);
        return 1.3;
      }
      default:
        return 0;
    }
  }

  private move(s: Stray, dt: number): void {
    const kind = s.kind;
    // airborne: a leap clear of a car, or a drop off a wall
    if (s.airborne) {
      s.vy -= GRAVITY * dt;
      const nx = s.pos.x + s.vel.x * dt;
      const nz = s.pos.z + s.vel.z * dt;
      const ahead = this.groundY(nx, nz, s.pos.y + 0.4);
      if (ahead === null) {
        s.vel.x = 0;
        s.vel.z = 0;
      } else {
        s.pos.x = nx;
        s.pos.z = nz;
      }
      s.pos.y += s.vy * dt;
      const g = this.groundY(s.pos.x, s.pos.z, s.pos.y + 0.5) ?? s.pos.y - 10;
      if (s.pos.y <= g) {
        s.pos.y = g;
        s.vy = 0;
        s.airborne = false;
        s.vel.multiplyScalar(0.3);
      }
      this.turn(s, dt, Math.hypot(s.vel.x, s.vel.z));
      return;
    }
    const speed = this.goal(s, _v);
    let tx = 0;
    let tz = 0;
    if (speed > 0) {
      const dx = _v.x - s.pos.x;
      const dz = _v.z - s.pos.z;
      const d = Math.hypot(dx, dz);
      const stopAt = s.state === 'greet' || s.state === 'follow' ? 0.35 : 0.15;
      if (d > stopAt) {
        const want = Math.min(speed, d * 3);
        tx = (dx / d) * want;
        tz = (dz / d) * want;
      }
    }
    const k = 1 - Math.exp(-dt * (s.state === 'flee' ? 10 : 6));
    s.vel.x += (tx - s.vel.x) * k;
    s.vel.z += (tz - s.vel.z) * k;
    const sp = Math.hypot(s.vel.x, s.vel.z);
    if (sp > 0.02) {
      let moved = false;
      // straight on, or veer round whatever is in the way
      for (const veer of [0, 0.7, -0.7, 1.5, -1.5]) {
        const c = Math.cos(veer);
        const sn = Math.sin(veer);
        const vx = s.vel.x * c + s.vel.z * sn;
        const vz = -s.vel.x * sn + s.vel.z * c;
        const nx = s.pos.x + vx * dt;
        const nz = s.pos.z + vz * dt;
        const g = this.groundY(nx, nz, s.pos.y + CLIMB[kind] + 0.25);
        if (g === null) continue;
        const rise = g - s.pos.y;
        if (rise > CLIMB[kind] || rise < -DROP[kind]) continue;
        // a calm stray keeps to its own floor; one running for it goes anywhere it can
        const calm = s.state === 'walk' || s.state === 'idle';
        if (calm && Math.abs(g - s.floor) > (kind === 'cat' ? 1.6 : 0.9)) continue;
        s.pos.x = nx;
        s.pos.z = nz;
        if (rise > 0.35) {
          // a hop up
          s.pos.y = g;
        } else if (rise < -0.35) {
          s.airborne = true;
          s.vy = 0;
        } else s.pos.y += rise * Math.min(1, dt * 14);
        if (veer !== 0) {
          s.vel.x = vx;
          s.vel.z = vz;
        }
        moved = true;
        break;
      }
      s.stuck = moved ? Math.max(0, s.stuck - dt) : s.stuck + dt;
      if (!moved) s.vel.multiplyScalar(0.5);
      // wedged somewhere it cannot get out of: home, out of sight of nothing much
      if (s.stuck > 6) {
        s.pos.copy(s.home);
        s.vel.set(0, 0, 0);
        s.stuck = 0;
        this.setState(s, 'sit', 3);
      }
    }
    this.turn(s, dt, sp);
  }

  private turn(s: Stray, dt: number, sp: number): void {
    const h = this.hero;
    let aim = s.facing;
    if (sp > 0.3) aim = Math.atan2(s.vel.x, s.vel.z);
    else if ((s.state === 'sniff' || s.state === 'wary') && this.biscuit) aim = Math.atan2(this.biscuit.x - s.pos.x, this.biscuit.z - s.pos.z);
    else if (s.state === 'petted') aim = s.petAim;
    else if (s.state === 'greet' || s.state === 'sit' || s.state === 'follow') {
      if (Math.hypot(h.x - s.pos.x, h.z - s.pos.z) < 8) aim = Math.atan2(h.x - s.pos.x, h.z - s.pos.z);
    }
    s.facing += angleTo(s.facing, aim) * Math.min(1, dt * (sp > 0.3 ? 9 : 4));
  }

  // ---- drawing --------------------------------------------------------------

  private draw(dt: number, cam: { x: number; z: number }): void {
    const mesh = this.mesh;
    let n = 0;
    let drawn = 0;
    const put = (m: Matrix4, colour: Color) => {
      mesh.setMatrixAt(n, m);
      mesh.setColorAt(n, colour);
      n++;
    };
    for (const s of this.all) {
      if (Math.hypot(s.pos.x - cam.x, s.pos.z - cam.z) > DRAW_R) continue;
      drawn++;
      this.pose(s, dt);
      const kind = s.kind;
      const cat = kind === 'cat';
      const sc = s.scale;
      const coat = _c.setHex(s.coat);
      _pale.copy(coat).lerp(_white, 0.5);
      _shade.copy(coat).multiplyScalar(0.72);
      // the body frame: at its feet, facing its way, scaled
      _e.set(0, s.facing, 0, 'YXZ');
      _q.setFromEuler(_e);
      _r.compose(s.pos, _q, _s.set(sc, sc, sc));
      // its back hips: lower when it sits or lies, pitched up to sit, nose down to sniff
      const hop = s.state === 'petted' && !cat ? Math.abs(Math.sin(this.time * 9)) * 0.04 : 0;
      const hipY = HIP_Y[kind] * (1 - 0.55 * s.sit - 0.62 * s.lie) + s.arch * 0.05 + hop;
      const pitch = -0.6 * s.sit + s.nose * 0.22;
      _e.set(pitch, 0, 0, 'YXZ');
      _q.setFromEuler(_e);
      _h.compose(_v.set(0, hipY, 0), _q, _s.set(1, 1 + s.arch * 0.18, 1));
      _m.multiplyMatrices(_r, _h);
      for (const [x, y, z, sx, sy, sz, tone, roll] of cat ? CAT_PARTS : DOG_PARTS) {
        _e.set(0, 0, roll ?? 0, 'YXZ');
        _q.setFromEuler(_e);
        _t.compose(_v.set(x, y, z), _q, _s.set(sx, sy, sz)).premultiply(_m);
        put(_t, tone === 'coat' ? coat : tone === 'pale' ? _pale : tone === 'shade' ? _shade : _c2.setHex(tone));
      }
      // legs: front ones stay upright when sitting, back ones fold under; lying, all tuck forward
      const swing = Math.min(0.8, Math.hypot(s.vel.x, s.vel.z) * (cat ? 0.22 : 0.15)) * (1 - s.sit) * (1 - s.lie);
      const len = LEG_L[kind] * (1 - 0.25 * s.lie);
      const w = LEG_W[kind];
      const bl = BODY_L[kind];
      const hipsZ = cat ? 0.0 : 0.0;
      const lx = cat ? 0.048 : 0.08;
      for (const [side, z, phase] of [
        [-1, bl, 0],
        [1, bl, Math.PI],
        [-1, hipsZ, Math.PI],
        [1, hipsZ, 0],
      ] as const) {
        const front = z > 0.1;
        const a = Math.sin(s.gait + phase) * swing + (front ? -pitch : -1.0 * s.sit) - 1.3 * s.lie;
        _e.set(a, 0, 0, 'YXZ');
        _q.setFromEuler(_e);
        // pivot at the top of the leg, the box hanging below it
        _t.compose(_v.set(side * lx, 0, z), _q, _one);
        _h.makeTranslation(0, -len / 2, 0).scale(_s.set(w, len, w));
        _t.multiply(_h).premultiply(_m);
        put(_t, coat);
      }
      // the tail: a cat's long and up (straight up when it is pleased), a dog's short and wagging
      const happy = s.state === 'petted' || s.state === 'greet' || s.state === 'follow' || s.state === 'sniff' || s.state === 'rub';
      const up = cat ? (happy ? 1.45 : 0.55 + 0.3 * Math.sin(this.time * 0.7 + s.id)) - s.lie * 0.5 + s.arch * 0.7 : 0.75 - s.sit * 0.4 - s.lie * 0.4;
      const wagRate = cat ? 1.3 : 6 + 10 * s.wag;
      const wagSize = cat ? 0.25 : 0.15 + 0.5 * s.wag;
      _e.set(up, Math.sin(this.time * wagRate + s.id) * wagSize, 0, 'YXZ');
      _q.setFromEuler(_e);
      const tl = cat ? 0.34 : 0.2;
      const tw = cat ? 0.035 : 0.045;
      _t.compose(_v.set(0, cat ? 0.03 : 0.1, cat ? -0.05 : -0.06), _q, _one);
      _h.makeTranslation(0, 0, -tl / 2).scale(_s.set(tw, tw, tl));
      _t.multiply(_h).premultiply(_m);
      put(_t, cat ? coat : _shade);
    }
    this.drawnN = drawn;
    mesh.count = n;
    mesh.visible = n > 0;
    if (n > 0) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  /** Ease its sit, lie, arch, wag and sniff towards what it is doing. */
  private pose(s: Stray, dt: number): void {
    const k = Math.min(1, dt * 6);
    const st = s.state;
    const sitting = st === 'sit' || (st === 'greet' && Math.hypot(s.vel.x, s.vel.z) < 0.3) || (st === 'petted' && s.kind === 'dog' && s.t > 0.5);
    s.sit += ((sitting ? 1 : 0) - s.sit) * k;
    s.lie += ((st === 'lie' ? 1 : 0) - s.lie) * k;
    s.arch += ((st === 'wary' ? 1 : 0) - s.arch) * Math.min(1, dt * 10);
    const happy = st === 'petted' || st === 'greet' || st === 'follow' || st === 'sniff';
    s.wag += ((happy ? 1 : 0) - s.wag) * k;
    // nose to the ground when sniffing about, or sniffing Biscuit
    const sniffing = (st === 'idle' && s.kind === 'dog' && Math.sin(this.time * 0.5 + s.id * 2) > 0.3) || st === 'sniff';
    s.nose += ((sniffing ? 1 : 0) - s.nose) * k;
    s.gait += dt * (4 + Math.hypot(s.vel.x, s.vel.z) * (s.kind === 'cat' ? 3.2 : 2.4));
  }
}
