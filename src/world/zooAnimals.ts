// The animals of Wildacre Zoo: over two hundred of them, of thirty-four
// kinds, each living its own day in its own pen. They walk, graze, lie in the
// sun, sit, stand up to look about, swim in their pools, climb onto their
// rocks and platforms, and the birds of the aviary fly about under the dome.
// Each kind has its own turn now and then: elephants trumpet, lions roar,
// gorillas beat their chests, cheetahs sprint, wolves howl, hippos yawn.
//
// In the Safari Plains the trail runs right through the herds: an animal on
// it steps off when a car comes, runs if the car is close, and some come over
// to look at a car that stops. The big ones (giraffes, zebras, rhinos,
// camels) are solid. Gunfire and explosions send them running, and nothing
// here is ever hurt.
//
// They are drawn as the boxes, balls and cones of world/zooSpecies.ts, all of
// them in three instanced meshes, and only those near the camera and in
// view; far off, their small parts are left out.

import { Color, Euler, Frustum, Group, InstancedMesh, Matrix4, Quaternion, Sphere, Vector3, type BufferGeometry, type Camera } from 'three';
import { G, RAPIER as R, groups, type Physics } from '../core/physics';
import { Rng } from '../core/rng';
import { GeoBuilder, SURFACES } from './geo';
import { worldMaterial } from './materials';
import { AVIARY, PEN_BY_ID, PENS, ZOO_BUILDINGS, penOutline, penTrees, polyDepth, type Pen, type Perch, type Pool, type Species } from './zooPlan';
import { BONE, BONE_NAMES, PARENT, SPECIES, type Act, type Coat, type SpeciesDef } from './zooSpecies';

/** Animals this far from the camera (and from her) stop and wait. */
const THINK_R = 260;
/** Small parts (eyes, hooves, spots) are drawn within this (times the animal's size class). */
const DETAIL_R = 48;
const NB = BONE_NAMES.length;
/** Cars, her, gunfire: what an animal minds. */
const CAR_NOTICE = 45;
const WHITE = 0xffffff;

/** The sounds the animals make (the game plays them by distance). */
export type ZooSound = 'roar' | 'trumpet' | 'howl' | 'bleat' | 'squawk' | 'thump' | 'quack' | 'cluck' | 'oink' | 'grunt' | 'woof' | 'moo' | 'neigh';

/** Each kind's big moment, and how far it carries. */
const SPECIAL_SOUND: Partial<Record<Species, [ZooSound, number, number]>> = {
  lion: ['roar', 1, 1],
  tiger: ['roar', 1.1, 1],
  bear: ['roar', 0.8, 0.8],
  elephant: ['trumpet', 1, 1],
  gorilla: ['thump', 1, 0.8],
  wolf: ['howl', 1, 0.9],
  hippo: ['grunt', 0.9, 0.8],
  sealion: ['woof', 1.3, 0.6],
  flamingo: ['squawk', 0.7, 0.4],
  penguin: ['squawk', 0.45, 0.4],
  chicken: ['cluck', 1, 0.5],
  duck: ['quack', 1, 0.5],
  cow: ['moo', 1, 0.75],
  horse: ['neigh', 1, 0.8],
};
/** Everyday noises: the sound, its pitch, and about how often (seconds). */
const CALLS: Partial<Record<Species, [ZooSound, number, number]>> = {
  goat: ['bleat', 1.15, 30],
  sheep: ['bleat', 0.9, 35],
  chicken: ['cluck', 1, 14],
  duck: ['quack', 1, 22],
  pig: ['oink', 1, 24],
  parrot: ['squawk', 1, 12],
  toucan: ['squawk', 0.75, 20],
  penguin: ['squawk', 0.45, 40],
  sealion: ['woof', 1.25, 30],
  monkey: ['squawk', 1.5, 35],
  rhino: ['grunt', 1.1, 80],
  cow: ['moo', 1, 50],
  horse: ['neigh', 1, 90],
};

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const ease = (cur: number, want: number, rate: number, dt: number) => cur + (want - cur) * (1 - Math.exp(-rate * dt));
const angleTo = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/** A species with its shape laid out for drawing. */
interface Kind {
  def: SpeciesDef;
  /** Bone offsets (x, y, z per bone) and which bones it has. */
  off: Float32Array;
  used: boolean[];
  /** Each part's own transform in its bone. */
  partMat: Matrix4[];
  /** Hip to ground, and the back hips (the pivot when it sits up). */
  legLen: number;
  pivot: [number, number, number];
  /** Its size in the ground plane, and its height. */
  radius: number;
  height: number;
  /** Bigger animals are drawn further off. */
  drawScale: number;
  /** Some parts belong to only some coats (a lion's mane). */
  coatParts: boolean;
}

interface Obstacles {
  circles: { x: number; z: number; r: number }[];
  rects: { x0: number; z0: number; x1: number; z1: number }[];
}

interface PenInfo {
  pen: Pen;
  poly: [number, number][];
  obstacles: Obstacles;
  pools: (Pool & { wy: number })[];
  perches: Perch[];
  aviary: boolean;
  safari: boolean;
  beasts: Beast[];
}

interface Jump {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  t: number;
  dur: number;
  h: number;
  /** Where it lands: a perch, or the ground. */
  onto: Perch | null;
}

/** One animal. */
class Beast {
  // where it is: feet on the ground (or perch, or water), facing yaw (+z at 0)
  x = 0;
  y = 0;
  z = 0;
  yaw = 0;
  speed = 0;
  turnRate = 0;
  act: Act = 'idle';
  t = 0;
  dur = 3;
  tx = 0;
  tz = 0;
  /** The pace it is heading there at. */
  pace = 0;
  /** Standing on this perch (or null: the ground). */
  perch: Perch | null = null;
  /** The perch it is making for, by way of `via` if that is a step up. */
  goal: Perch | null = null;
  jump: Jump | null = null;
  /** Up in the air (aviary birds): height above the ground. */
  air = false;
  /** Coming down to land (its spot chosen). */
  landing = false;
  fy = 0;
  fty = 4;
  /** Running from something, for this long. */
  fear = 0;
  /** Off the safari trail for a car, for this long. */
  dodge = 0;
  stuck = 0;
  /** Which side it lies on. */
  side: number;
  lyingSide = false;
  // the pose, eased
  phase = 0;
  walkA = 0;
  runA = 0;
  graze = 0;
  lie = 0;
  sit = 0;
  stand = 0;
  swim = 0;
  fly = 0;
  spec = 0;
  oneLeg = 0;
  jaw = 0;
  look = 0;
  lookWant = 0;
  lookT = 0;
  drawn = false;
  dist = 0;
  body: R.RigidBody | null = null;
  readonly colors: Float32Array;
  mother: Beast | null = null;

  constructor(
    readonly id: number,
    readonly kind: Kind,
    readonly info: PenInfo,
    readonly size: number,
    readonly young: boolean,
    readonly coatIdx: number,
    readonly seed: number,
  ) {
    this.side = seed > 0.5 ? 1 : -1;
    const coat = kind.def.coats[coatIdx % kind.def.coats.length]!;
    const parts = kind.def.parts;
    this.colors = new Float32Array(parts.length * 3);
    const c = new Color();
    parts.forEach((p, i) => {
      const tone = p.tone;
      c.setHex(typeof tone === 'number' ? tone : coat[tone as keyof Coat]);
      // the young a touch paler, everyone a touch different
      if (young) c.lerp(_white, 0.12);
      const v = 0.96 + seed * 0.08;
      this.colors[i * 3] = c.r * v;
      this.colors[i * 3 + 1] = c.g * v;
      this.colors[i * 3 + 2] = c.b * v;
    });
  }

  get species(): Species {
    return this.kind.def.id;
  }
  get pen(): Pen {
    return this.info.pen;
  }
  get life() {
    return this.kind.def.life;
  }
  get radius(): number {
    return this.kind.radius * this.size;
  }
}

/** What the outside world looks like to the animals this frame. */
export interface ZooCar {
  readonly active: boolean;
  readonly phys: { readonly pos: Vector3; readonly vel: Vector3; readonly speed: number };
}

export interface ZooFrame {
  hero: { x: number; y: number; z: number; onFoot: boolean };
  cars: readonly ZooCar[];
  camera: Camera;
  /** Draw distance (from the quality preset), before each kind's size. */
  range: number;
}

/** A read-only look at one animal, for tests and the debug state. */
export interface ZooAnimalView {
  readonly species: Species;
  readonly pen: Pen;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly act: Act;
  readonly air: boolean;
  readonly young: boolean;
}

const _m = new Matrix4();
const _b = new Matrix4();
const _q = new Quaternion();
const _e = new Euler(0, 0, 0, 'YXZ');
const _p = new Vector3();
const _s = new Vector3();
const _v = new Vector3();
const _white = new Color(WHITE);
const _frustum = new Frustum();
const _pv = new Matrix4();
const _sphere = new Sphere();
const _p2 = new Vector3();
// per-bone pose: rotations, y scale, and the bones' world matrices
const RX = new Float32Array(NB);
const RY = new Float32Array(NB);
const RZ = new Float32Array(NB);
const SY = new Float32Array(NB);
const WORLD: Matrix4[] = Array.from({ length: NB }, () => new Matrix4());

function shapes(): BufferGeometry[] {
  const box = new GeoBuilder();
  box.box(0, 0, 0, 1, 1, 1, WHITE);
  const ball = new GeoBuilder();
  ball.sphere(0, 0, 0, 0.5, 0.5, 0.5, WHITE, SURFACES.plain, 6, 4);
  const cone = new GeoBuilder();
  cone.cylinder(0, 0, 0, 0.5, 1, 4, WHITE, 'y', WHITE, 0);
  return [box.build(), ball.build(), cone.build()];
}

/** Lay a species out for drawing. */
function makeKind(def: SpeciesDef): Kind {
  const off = new Float32Array(NB * 3);
  const used = BONE_NAMES.map((n) => n === 'root' || def.bones[n] !== undefined);
  BONE_NAMES.forEach((n, i) => {
    const o = def.bones[n];
    if (o) off.set(o, i * 3);
  });
  for (const p of def.parts) used[p.bone] = true;
  // a part's bone needs its parents
  for (let i = NB - 1; i > 0; i--) if (used[i]) used[PARENT[i]!] = true;
  const partMat = def.parts.map((p) => {
    const m = new Matrix4();
    const r = p.rot ?? [0, 0, 0];
    m.compose(_p.set(p.at[0], p.at[1], p.at[2]), _q.setFromEuler(new Euler(r[0], r[1], r[2])), _s.set(p.size[0], p.size[1], p.size[2]));
    return m;
  });
  const legOff = def.bones.bl ?? def.bones.fl ?? [0, -def.bodyY, 0];
  const legLen = def.bodyY + (def.bones.fl?.[1] ?? -def.bodyY);
  const bodyPart = def.parts.find((p) => p.bone === BONE.body);
  const bodyLen = bodyPart ? Math.max(bodyPart.size[0], bodyPart.size[2]) : 0.5;
  // height at rest: lay the bones out and take the tallest part
  const ys = new Float32Array(NB);
  for (let i = 1; i < NB; i++) ys[i] = ys[PARENT[i]!]! + off[i * 3 + 1]!;
  let height = 0;
  for (const p of def.parts) height = Math.max(height, ys[p.bone]! + p.at[1] + p.size[1] / 2);
  return {
    def,
    off,
    used,
    partMat,
    legLen: Math.max(0.05, legLen),
    pivot: [0, legOff[1], legOff[2]],
    radius: bodyLen * 0.5,
    height,
    drawScale: clamp(Math.sqrt(height / 1.5), 0.45, 1.6),
    coatParts: def.parts.some((p) => p.coat !== undefined),
  };
}

export class ZooAnimals {
  readonly root = new Group();
  private all: Beast[] = [];
  private pens: PenInfo[] = [];
  private kinds = new Map<Species, Kind>();
  private meshes: InstancedMesh[] = [];
  private rng: Rng;
  private time = 0;
  private trail: [number, number][];
  private hero: ZooFrame['hero'] = { x: 0, y: 0, z: 0, onFoot: false };
  /** Moving cars near the zoo, and the ones stopped in the safari. */
  private cars: { x: number; z: number; vx: number; vz: number; speed: number }[] = [];
  private drawnN = 0;
  private physics: Physics | null;
  /** An animal made a sound: what, where, its pitch and how loud (1 carries furthest). */
  onSound: (sound: ZooSound, x: number, y: number, z: number, pitch: number, loud: number) => void = () => {};

  constructor(
    private heightAt: (x: number, z: number) => number,
    physics: Physics | null,
    trail: readonly { x: number; z: number }[],
    seed: number,
    /** The zoo's pens, and any others (the fields of the farm on the Downs). */
    pens: readonly Pen[] = PENS,
  ) {
    this.physics = physics;
    this.rng = new Rng(seed);
    this.trail = trail.map((p) => [p.x, p.z]);
    for (const id of Object.keys(SPECIES) as Species[]) this.kinds.set(id, makeKind(SPECIES[id]));
    const counts = [0, 0, 0];
    let id = 0;
    for (const pen of pens) {
      const info = this.penInfo(pen);
      this.pens.push(info);
      for (const [sp, n] of pen.animals) {
        const kind = this.kinds.get(sp)!;
        const def = kind.def;
        const youngN = def.young ? Math.round(n * def.young[0]) : 0;
        let firstAdult: Beast | null = null;
        for (let k = 0; k < n; k++) {
          const young = k >= n - youngN;
          const s = this.rng.next();
          const size = young ? def.young![1] * (0.9 + 0.2 * s) : def.size[0] + (def.size[1] - def.size[0]) * s;
          // a coat each: young ones never get the coat with extra parts (no maned cubs)
          let coat = k % def.coats.length;
          if (young && kind.coatParts) coat = def.coats.length - 1;
          const b = new Beast(id++, kind, info, size, young, coat, this.rng.next());
          if (young) b.mother = firstAdult;
          else firstAdult ??= b;
          if (!this.place(b)) continue;
          info.beasts.push(b);
          this.all.push(b);
          for (const p of def.parts) counts[p.prim]++;
          // the big ones are solid to cars and to her
          if (def.solid && physics) {
            const [hx, hy, hz] = def.solid;
            const body = physics.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(b.x, b.y + hy * size, b.z));
            physics.world.createCollider(
              R.ColliderDesc.cuboid(hx * size, hy * size, hz * size)
                .setCollisionGroups(groups(G.PROP, G.VEHICLE | G.HERO))
                .setFriction(0.6),
              body,
            );
            b.body = body;
          }
        }
      }
    }
    const geos = shapes();
    const mat = worldMaterial();
    geos.forEach((g, k) => {
      const mesh = new InstancedMesh(g, mat, Math.max(1, counts[k]!));
      mesh.name = ['zoo animals: boxes', 'zoo animals: balls', 'zoo animals: cones'][k]!;
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.castShadow = k < 2;
      mesh.receiveShadow = true;
      mesh.setColorAt(0, _white);
      this.meshes.push(mesh);
      this.root.add(mesh);
    });
    this.root.name = 'zoo animals';
  }

  get count(): number {
    return this.all.length;
  }

  /** How many were drawn last frame. */
  get drawn(): number {
    return this.drawnN;
  }

  /** How many kinds live here. */
  get speciesCount(): number {
    return new Set(this.all.map((b) => b.species)).size;
  }

  get animals(): readonly ZooAnimalView[] {
    return this.all;
  }

  /** Gunfire or an explosion: everything near runs (and the birds take off). */
  scare(x: number, z: number, r: number): void {
    for (const b of this.all) {
      const d = Math.hypot(b.x - x, b.z - z);
      if (d > r) continue;
      b.fear = 3 + 3 * this.rng.next() * (1 - d / r);
      if (b.life.flies) {
        this.takeOff(b);
        this.setAct(b, 'fly', 4 + this.rng.next() * 4);
        continue;
      }
      if (b.perch || b.jump || b.life.walk < 0.2) continue;
      this.setAct(b, 'run', b.fear);
      this.fleeFrom(b, x, z);
    }
  }

  update(dt: number, f: ZooFrame): void {
    if (dt <= 0) {
      this.draw(f);
      return;
    }
    dt = Math.min(dt, 0.1);
    this.time += dt;
    this.hero = f.hero;
    const cam = f.camera.position;
    // cars near the zoo
    this.cars.length = 0;
    for (const c of f.cars) {
      if (!c.active) continue;
      const p = c.phys.pos;
      if (p.x < 380 || p.z < 60 || p.y > this.heightAt(p.x, p.z) + 12) continue;
      this.cars.push({ x: p.x, z: p.z, vx: c.phys.vel.x, vz: c.phys.vel.z, speed: Math.abs(c.phys.speed) });
    }
    const r2 = THINK_R * THINK_R;
    for (const b of this.all) {
      const dc = (b.x - cam.x) ** 2 + (b.z - cam.z) ** 2;
      const dh = (b.x - f.hero.x) ** 2 + (b.z - f.hero.z) ** 2;
      b.dist = Math.sqrt(dc);
      if (dc > r2 && dh > r2) continue;
      this.think(b, dt);
    }
    for (const info of this.pens) this.spread(info, dt);
    for (const b of this.all) {
      if (!b.body) continue;
      const [, hy] = b.kind.def.solid!;
      b.body.setNextKinematicTranslation({ x: b.x, y: b.y + hy * b.size, z: b.z });
      _q.setFromAxisAngle(_v.set(0, 1, 0), b.yaw);
      b.body.setNextKinematicRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w });
    }
    this.draw(f);
  }

  dispose(): void {
    for (const m of this.meshes) {
      m.geometry.dispose();
      m.dispose();
    }
    if (this.physics) for (const b of this.all) if (b.body) this.physics.world.removeRigidBody(b.body);
  }

  // ---- the pens ----------------------------------------------------------------------

  private penInfo(pen: Pen): PenInfo {
    const circles: Obstacles['circles'] = [];
    const rects: Obstacles['rects'] = [];
    const [x0, z0, x1, z1] = pen.rect;
    for (const q of pen.props ?? []) {
      switch (q.kind) {
        case 'log': {
          const n = Math.max(2, Math.ceil(q.len / 1.4));
          for (let k = 0; k < n; k++) {
            const u = (k / (n - 1) - 0.5) * q.len;
            circles.push({ x: q.x + Math.sin(q.yaw) * u, z: q.z + Math.cos(q.yaw) * u, r: 0.55 });
          }
          break;
        }
        case 'shelter':
          circles.push({ x: q.x, z: q.z, r: Math.max(q.w, q.d) / 2 + 0.3 });
          break;
        case 'boulder':
          circles.push({ x: q.x, z: q.z, r: q.r + 0.3 });
          break;
        case 'cave':
          circles.push({ x: q.x, z: q.z, r: 3.2 });
          break;
        case 'coop':
        case 'ark':
          circles.push({ x: q.x, z: q.z, r: 1.8 });
          break;
        case 'frame':
          circles.push({ x: q.x, z: q.z, r: 1.6 });
          break;
        case 'trough':
        case 'feeder':
          circles.push({ x: q.x, z: q.z, r: 1.4 });
          break;
        default:
          circles.push({ x: q.x, z: q.z, r: 1.1 });
      }
    }
    for (const [tx, tz] of penTrees(pen)) circles.push({ x: tx, z: tz, r: pen.trees?.kind === 'bamboo' ? 0.9 : 0.7 });
    for (const b of ZOO_BUILDINGS) {
      if (b.x < x0 || b.x > x1 || b.z < z0 || b.z > z1) continue;
      const along = Math.abs(Math.sin(b.yaw)) > 0.5;
      const ex = (along ? b.d : b.w) / 2 + 0.6;
      const ez = (along ? b.w : b.d) / 2 + 0.6;
      rects.push({ x0: b.x - ex, z0: b.z - ez, x1: b.x + ex, z1: b.z + ez });
    }
    for (const [bx0, bz0, bx1, bz1] of pen.blocks ?? []) rects.push({ x0: bx0 - 0.6, z0: bz0 - 0.6, x1: bx1 + 0.6, z1: bz1 + 0.6 });
    for (const id of pen.inside ?? []) {
      const q = PEN_BY_ID[id];
      if (q) rects.push({ x0: q.rect[0] - 1, z0: q.rect[1] - 1, x1: q.rect[2] + 1, z1: q.rect[3] + 1 });
    }
    return {
      pen,
      poly: penOutline(pen),
      obstacles: { circles, rects },
      pools: (pen.pools ?? []).map((p) => ({ ...p, wy: this.heightAt(p.x, p.z) + 0.14 })),
      perches: pen.perches ?? [],
      aviary: pen.id === 'aviary',
      safari: pen.id === 'safari',
      beasts: [],
    };
  }

  /** Somewhere to start: inside its pen, clear of everything; swimmers often in the water. */
  private place(b: Beast): boolean {
    const info = b.info;
    const [x0, z0, x1, z1] = info.pen.rect;
    const L = b.life;
    for (let k = 0; k < 80; k++) {
      let x = x0 + this.rng.next() * (x1 - x0);
      let z = z0 + this.rng.next() * (z1 - z0);
      const pool = info.pools[0];
      if (pool && L.water === 'swim' && this.rng.next() < 0.5) {
        const a = this.rng.next() * Math.PI * 2;
        const r = Math.sqrt(this.rng.next()) * 0.7;
        x = pool.x + Math.sin(a) * pool.rx * r;
        z = pool.z + Math.cos(a) * pool.rz * r;
      }
      if (!this.valid(b, x, z)) continue;
      b.x = b.tx = x;
      b.z = b.tz = z;
      b.yaw = this.rng.next() * Math.PI * 2;
      b.y = this.heightAt(x, z);
      if (L.flies) {
        b.air = true;
        b.fy = 3 + this.rng.next() * 6;
        b.y += b.fy;
        b.fly = 1;
        b.act = 'fly';
        this.skyTarget(b);
      } else {
        const start: Act[] = ['idle', 'graze', 'lie'];
        b.act = L.acts.some(([a]) => a === 'lie') ? this.rng.pick(start) : 'idle';
        if (b.act === 'lie') b.lie = 1;
        if (b.act === 'graze') b.graze = 1;
      }
      b.dur = 1 + this.rng.next() * 6;
      return true;
    }
    return false;
  }

  /** Can it stand here? Inside its pen by its margin, out of buildings, props, inner pens and (if it keeps dry) water. */
  private valid(b: Beast, x: number, z: number): boolean {
    const info = b.info;
    const r = b.radius;
    const L = b.life;
    if (info.aviary) {
      if (Math.hypot(x - AVIARY.x, z - AVIARY.z) > AVIARY.r - 2.5 - r) return false;
    } else if (polyDepth(info.poly, x, z) < L.margin + r * 0.6) return false;
    const o = info.obstacles;
    for (const c of o.circles) if ((x - c.x) ** 2 + (z - c.z) ** 2 < (c.r + r * 0.7) ** 2) return false;
    for (const q of o.rects) if (x > q.x0 - r && x < q.x1 + r && z > q.z0 - r && z < q.z1 + r) return false;
    if (!b.air && !b.perch && !b.jump)
      for (const p of info.perches) if (Math.abs(x - p.x) < p.hx + r * 0.6 + 0.2 && Math.abs(z - p.z) < p.hz + r * 0.6 + 0.2) return false;
    if (L.water === 'no') for (const p of info.pools) if (((x - p.x) / (p.rx + r + 0.4)) ** 2 + ((z - p.z) / (p.rz + r + 0.4)) ** 2 < 1) return false;
    return true;
  }

  /** Which pool is (x, z) in, and how far in (0 at the edge, 1 at the middle)? */
  private inPool(b: Beast, x: number, z: number): { pool: PenInfo['pools'][number]; depth: number } | null {
    for (const p of b.info.pools) {
      const e = Math.sqrt(((x - p.x) / p.rx) ** 2 + ((z - p.z) / p.rz) ** 2);
      if (e < 1) return { pool: p, depth: 1 - e };
    }
    return null;
  }

  // ---- thinking -----------------------------------------------------------------------

  private setAct(b: Beast, act: Act, dur: number): void {
    b.act = act;
    b.t = 0;
    b.dur = dur;
    b.stuck = 0;
    b.goal = null;
    b.pace = 0;
    if (act === 'lie') b.lyingSide = b.kind.def.motion.lie === 'side' || (b.kind.def.motion.lie === 'sphinx' && this.rng.next() < 0.35);
  }

  /** What next: a weighted pick from its kind's day. */
  private nextAct(b: Beast): void {
    const L = b.life;
    const info = b.info;
    const options = L.acts.filter(([a]) => {
      if (a === 'swim') return info.pools.length > 0 && L.water !== 'no';
      if (a === 'perch') return !!L.perches && this.reachable(b).length > 0;
      if (a === 'fly') return !!L.flies;
      if (a === 'special') return !!L.special;
      return true;
    });
    let total = 0;
    for (const o of options) total += o[1];
    let pick = this.rng.next() * total;
    let chosen = options[0] ?? (['idle', 1, 2, 5] as [Act, number, number, number]);
    for (const o of options) {
      pick -= o[1];
      if (pick <= 0) {
        chosen = o;
        break;
      }
    }
    const [act, , lo, hi] = chosen;
    this.setAct(b, act, lo + (hi - lo) * this.rng.next());
    this.begin(b);
    if (act === 'special') {
      const snd = SPECIAL_SOUND[b.species];
      if (snd && b.dist < 160) this.onSound(snd[0], b.x, b.y + b.kind.height * b.size, b.z, snd[1] * (b.young ? 1.4 : 1) * (0.94 + 0.12 * this.rng.next()), snd[2] * (b.young ? 0.5 : 1));
    }
  }

  /** Set up an activity: where to walk, swim or climb to. */
  private begin(b: Beast): void {
    const L = b.life;
    switch (b.act) {
      case 'walk':
        this.pickTarget(b, false);
        b.pace = L.walk;
        break;
      case 'run':
        this.pickTarget(b, false, 2.2);
        b.pace = L.run;
        break;
      case 'special':
        if (L.special === 'sprint') {
          this.pickTarget(b, false, 4);
          b.pace = L.run;
        }
        break;
      case 'swim': {
        const pool = b.info.pools[Math.floor(this.rng.next() * b.info.pools.length)];
        if (pool) this.poolTarget(b, pool, L.water === 'wade' ? 0.55 : 0.75);
        b.pace = L.swimSpeed ?? L.walk;
        break;
      }
      case 'perch': {
        const ok = this.reachable(b);
        b.goal = ok.length ? ok[Math.floor(this.rng.next() * ok.length)]! : null;
        if (!b.goal) this.setAct(b, 'idle', 3);
        break;
      }
      case 'fly':
        if (!b.air) this.takeOff(b);
        this.skyTarget(b);
        break;
    }
  }

  /** Perches it can get onto from where it is. */
  private reachable(b: Beast): Perch[] {
    const L = b.life;
    const up = L.jump ?? 0.6;
    const out: Perch[] = [];
    for (const p of b.info.perches) {
      if (p === b.perch) continue;
      if (L.flies) {
        out.push(p);
        continue;
      }
      const from = b.perch ? b.perch.y : 0;
      if (p.y - from > up) continue;
      if (b.perch && Math.hypot(p.x - b.x, p.z - b.z) > 14) continue;
      out.push(p);
    }
    return out;
  }

  /** A random spot to walk to: near where it is, by its herd, by its mother, or over to her or a stopped car. */
  private pickTarget(b: Beast, water: boolean, far = 1): void {
    const info = b.info;
    const [x0, z0, x1, z1] = info.pen.rect;
    const L = b.life;
    let cx = b.x;
    let cz = b.z;
    let spread = Math.min(26, Math.max(x1 - x0, z1 - z0) * 0.5) * far;
    // young stay by their mothers
    if (b.mother && b.mother.info === info) {
      cx = b.mother.x;
      cz = b.mother.z;
      spread = 3 + b.mother.radius * 2;
    } else if (L.herd) {
      let n = 0;
      let hx = 0;
      let hz = 0;
      for (const o of info.beasts) {
        if (o === b || o.kind !== b.kind || o.perch) continue;
        hx += o.x;
        hz += o.z;
        n++;
      }
      if (n && Math.hypot(hx / n - b.x, hz / n - b.z) > L.herd) {
        cx = hx / n;
        cz = hz / n;
        spread = L.herd * 0.6;
      }
    }
    // the curious come over to her; the safari herds come to look at a car that stops
    const h = this.hero;
    if (L.curious && h.onFoot && Math.hypot(h.x - b.x, h.z - b.z) < 16 && this.rng.next() < 0.45) {
      cx = h.x;
      cz = h.z;
      spread = 2.5;
    } else if (info.safari && this.rng.next() < 0.35) {
      for (const c of this.cars)
        if (c.speed < 0.6 && Math.hypot(c.x - b.x, c.z - b.z) < 38) {
          const a = this.rng.next() * Math.PI * 2;
          cx = c.x + Math.sin(a) * 5;
          cz = c.z + Math.cos(a) * 5;
          spread = 1.5;
          break;
        }
    }
    const carNear = info.safari && this.cars.some((c) => c.speed > 1 && Math.hypot(c.x - b.x, c.z - b.z) < 60);
    for (let k = 0; k < 16; k++) {
      const a = this.rng.next() * Math.PI * 2;
      const d = Math.sqrt(this.rng.next()) * spread;
      const x = clamp(cx + Math.sin(a) * d, x0, x1);
      const z = clamp(cz + Math.cos(a) * d, z0, z1);
      if (!this.valid(b, x, z)) continue;
      const wet = this.inPool(b, x, z);
      // keep dry unless it is a wader (flamingos stand about in their lagoon)
      if (wet && !water && !(L.water === 'wade' && this.rng.next() < 0.6)) continue;
      if (carNear && this.trailDist(x, z).d < 7) continue;
      b.tx = x;
      b.tz = z;
      return;
    }
    b.tx = b.x;
    b.tz = b.z;
  }

  private poolTarget(b: Beast, p: Pool, reach: number): void {
    for (let k = 0; k < 10; k++) {
      const a = this.rng.next() * Math.PI * 2;
      const r = Math.sqrt(this.rng.next()) * reach;
      const x = p.x + Math.sin(a) * p.rx * r;
      const z = p.z + Math.cos(a) * p.rz * r;
      if (!this.valid(b, x, z)) continue;
      b.tx = x;
      b.tz = z;
      return;
    }
    b.tx = p.x;
    b.tz = p.z;
  }

  /** Somewhere in the aviary's air. */
  private skyTarget(b: Beast): void {
    const h = 2.5 + this.rng.next() * (AVIARY.h * 0.6);
    const room = (AVIARY.r - 4) * Math.sqrt(Math.max(0.05, 1 - (h / AVIARY.h) ** 2));
    const a = this.rng.next() * Math.PI * 2;
    const d = Math.sqrt(this.rng.next()) * room;
    b.tx = AVIARY.x + Math.sin(a) * d;
    b.tz = AVIARY.z + Math.cos(a) * d;
    b.fty = h;
  }

  private takeOff(b: Beast): void {
    if (b.air) return;
    b.air = true;
    b.fy = b.y - this.heightAt(b.x, b.z);
    b.perch = null;
    b.jump = null;
  }

  private fleeFrom(b: Beast, x: number, z: number): void {
    const dx = b.x - x;
    const dz = b.z - z;
    const d = Math.hypot(dx, dz) || 1;
    for (let k = 0; k < 10; k++) {
      const a = Math.atan2(dx / d, dz / d) + (this.rng.next() - 0.5) * (1 + k * 0.3);
      const run = 8 + this.rng.next() * 10;
      const tx = b.x + Math.sin(a) * run;
      const tz = b.z + Math.cos(a) * run;
      if (this.valid(b, tx, tz)) {
        b.tx = tx;
        b.tz = tz;
        b.pace = b.life.run;
        return;
      }
    }
    this.pickTarget(b, false, 1.5);
    b.pace = b.life.run;
  }

  /** Distance to the safari trail's centre line, and the way off it. */
  private trailDist(x: number, z: number): { d: number; px: number; pz: number; nx: number; nz: number } {
    let best = Infinity;
    let px = x;
    let pz = z;
    let ux = 1;
    let uz = 0;
    const t = this.trail;
    for (let i = 1; i < t.length; i++) {
      const [ax, az] = t[i - 1]!;
      const [bx, bz] = t[i]!;
      const dx = bx - ax;
      const dz = bz - az;
      const l2 = dx * dx + dz * dz || 1;
      const s = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1);
      const qx = ax + dx * s;
      const qz = az + dz * s;
      const d = (x - qx) ** 2 + (z - qz) ** 2;
      if (d < best) {
        best = d;
        px = qx;
        pz = qz;
        ux = dx;
        uz = dz;
      }
    }
    const d = Math.sqrt(best);
    let nx = x - px;
    let nz = z - pz;
    const nl = Math.hypot(nx, nz);
    if (nl > 0.05) {
      nx /= nl;
      nz /= nl;
    } else {
      const ul = Math.hypot(ux, uz) || 1;
      nx = -uz / ul;
      nz = ux / ul;
    }
    return { d, px, pz, nx, nz };
  }

  /** Cars, her: get out of the way. */
  private watch(b: Beast): void {
    const L = b.life;
    if (b.air || b.jump || b.perch || L.walk < 0.2) return;
    const info = b.info;
    for (const c of this.cars) {
      if (c.speed < 1) continue;
      const dx = b.x - c.x;
      const dz = b.z - c.z;
      const d = Math.hypot(dx, dz);
      if (d > CAR_NOTICE) continue;
      // coming this way?
      const closing = (-(dx * c.vx + dz * c.vz)) / (d || 1);
      if (info.safari && b.dodge <= 0 && this.trail.length > 1) {
        const tr = this.trailDist(b.x, b.z);
        if (tr.d < 7 && (closing > 0.5 || d < 12)) {
          const off = 9 + this.rng.next() * 5;
          let tx = tr.px + tr.nx * off;
          let tz = tr.pz + tr.nz * off;
          if (!this.valid(b, tx, tz)) {
            tx = tr.px - tr.nx * off;
            tz = tr.pz - tr.nz * off;
          }
          if (this.valid(b, tx, tz)) {
            this.setAct(b, d < 16 ? 'run' : 'walk', 6);
            b.tx = tx;
            b.tz = tz;
            b.pace = d < 16 ? Math.min(L.run, Math.max(L.walk * 2.5, 4)) : Math.max(L.walk * 1.8, 1.5);
            b.dodge = 5;
            return;
          }
        }
      }
      if (d < 9 && closing > 1 && b.fear <= 0) {
        b.fear = 2.5;
        this.setAct(b, 'run', 2.5);
        this.fleeFrom(b, c.x, c.z);
        return;
      }
    }
    // her, on foot, too close
    const h = this.hero;
    if (h.onFoot && L.shy > 0 && Math.abs(h.y - b.y) < 3) {
      const d = Math.hypot(b.x - h.x, b.z - h.z);
      if (d < L.shy && b.fear <= 0 && b.act !== 'run') {
        b.fear = 1.5;
        this.setAct(b, 'walk', 3);
        this.fleeFrom(b, h.x, h.z);
        b.pace = Math.max(L.walk * 1.6, 0.6);
      }
    }
  }

  private think(b: Beast, dt: number): void {
    const L = b.life;
    b.t += dt;
    b.fear = Math.max(0, b.fear - dt);
    b.dodge = Math.max(0, b.dodge - dt);
    this.watch(b);
    if (b.dist < 60) {
      const call = CALLS[b.species];
      if (call && this.rng.next() < dt / call[2]) this.onSound(call[0], b.x, b.y + b.kind.height * b.size, b.z, call[1] * (0.92 + 0.16 * this.rng.next()), 0.35);
    }
    if (b.jump) {
      this.leap(b, dt);
      this.pose(b, dt);
      return;
    }
    if (b.air) {
      this.flyAbout(b, dt);
      this.pose(b, dt);
      return;
    }
    const ground = this.heightAt(b.x, b.z);
    switch (b.act) {
      case 'walk':
      case 'run':
      case 'swim': {
        if (this.needDown(b)) break;
        const arrived = this.moveTo(b, b.pace, dt);
        if (arrived || b.stuck > 1.2) {
          if (b.act === 'swim') {
            const pool = b.info.pools[0];
            if (L.water === 'wade') b.pace = 0;
            else if (pool) this.poolTarget(b, this.inPool(b, b.x, b.z)?.pool ?? pool, 0.75);
          } else if (b.act === 'walk' && b.t < b.dur * 0.6) this.pickTarget(b, false);
          else b.t = b.dur;
        }
        break;
      }
      case 'perch':
        this.climb(b, dt);
        break;
      case 'special':
        if (L.special === 'sprint' && !this.needDown(b)) {
          if (this.moveTo(b, b.pace, dt) || b.stuck > 0.8) this.pickTarget(b, false, 4);
        } else this.brake(b, dt);
        break;
      case 'graze':
        // a step forward now and then
        if (!b.perch && Math.sin(this.time * 0.7 + b.seed * 40) > 0.85) {
          b.tx = b.x + Math.sin(b.yaw) * 2;
          b.tz = b.z + Math.cos(b.yaw) * 2;
          this.moveTo(b, L.walk * 0.35, dt);
        } else this.brake(b, dt);
        break;
      default:
        this.brake(b, dt);
    }
    // the floor under it: the ground, its perch, or the water
    const wet = !b.perch ? this.inPool(b, b.x, b.z) : null;
    let swimWant = 0;
    let floating = ground;
    if (wet && L.water === 'swim') {
      const def = b.kind.def;
      const d = wet.depth * Math.min(wet.pool.rx, wet.pool.rz);
      swimWant = clamp(d / (0.6 + def.bodyY * b.size), 0, 1);
      floating = wet.pool.wy - (def.motion.swimDrop + def.bodyY) * b.size;
    }
    b.swim = ease(b.swim, swimWant, 3, dt);
    b.y = b.perch ? ground + b.perch.y : ground + (floating - ground) * b.swim;
    if (b.t >= b.dur) this.finish(b);
    this.pose(b, dt);
  }

  /** At the end of an activity: off the perch first if the next one is down on the ground, out of the water if it is on land. */
  private finish(b: Beast): void {
    this.nextAct(b);
    const L = b.life;
    // out of the water before lying down or sitting about on land
    if (!b.perch && L.water === 'swim' && b.act !== 'swim' && b.act !== 'walk' && b.act !== 'run' && this.inPool(b, b.x, b.z)) {
      this.setAct(b, 'walk', 8);
      this.pickTarget(b, false);
      b.pace = L.walk;
    }
  }

  /** On a perch, but about to walk: jump down first. */
  private needDown(b: Beast): boolean {
    if (!b.perch) return false;
    this.getDown(b);
    return true;
  }

  private getDown(b: Beast): void {
    const from = b.perch;
    if (!from) return;
    for (let k = 0; k < 14; k++) {
      const a = this.rng.next() * Math.PI * 2;
      const d = Math.max(from.hx, from.hz) + b.radius + 0.8 + this.rng.next() * 2;
      const x = from.x + Math.sin(a) * d;
      const z = from.z + Math.cos(a) * d;
      // a lower perch underneath (the tiers of Lion Rock), or the ground
      const under = this.perchUnder(b, x, z, from);
      if (under) {
        this.leapTo(b, x, z, under);
        return;
      }
      b.perch = null;
      const ok = this.valid(b, x, z);
      b.perch = from;
      if (ok) {
        this.leapTo(b, x, z, null);
        return;
      }
    }
    // nowhere to land: stay up there a while longer
    this.setAct(b, b.life.perchPose === 'lie' ? 'lie' : 'idle', 4);
  }

  /** The highest perch under (x, z), lower than `below`. */
  private perchUnder(b: Beast, x: number, z: number, below: Perch | null): Perch | null {
    let best: Perch | null = null;
    for (const p of b.info.perches) {
      if (below && p.y >= below.y) continue;
      if (Math.abs(x - p.x) > p.hx * 0.8 || Math.abs(z - p.z) > p.hz * 0.8) continue;
      if (!best || p.y > best.y) best = p;
    }
    return best;
  }

  private leapTo(b: Beast, x: number, z: number, onto: Perch | null): void {
    const y1 = this.heightAt(x, z) + (onto ? onto.y : 0);
    const d = Math.hypot(x - b.x, z - b.z);
    const dy = y1 - b.y;
    b.jump = {
      x0: b.x,
      y0: b.y,
      z0: b.z,
      x1: x,
      y1,
      z1: z,
      t: 0,
      dur: 0.45 + d * 0.06 + Math.abs(dy) * 0.08,
      h: 0.35 + Math.max(0, dy) * 0.25 + d * 0.04,
      onto,
    };
    b.yaw = Math.atan2(x - b.x, z - b.z);
  }

  private leap(b: Beast, dt: number): void {
    const j = b.jump!;
    j.t += dt;
    const s = clamp(j.t / j.dur, 0, 1);
    const top = Math.max(j.y0, j.y1) + j.h;
    // a parabola through the start, the top and the end
    const y = (1 - s) * (1 - s) * j.y0 + 2 * (1 - s) * s * (2 * top - (j.y0 + j.y1) / 2) + s * s * j.y1;
    b.x = j.x0 + (j.x1 - j.x0) * s;
    b.z = j.z0 + (j.z1 - j.z0) * s;
    b.y = y;
    b.speed = Math.hypot(j.x1 - j.x0, j.z1 - j.z0) / j.dur;
    if (s >= 1) {
      b.jump = null;
      b.perch = j.onto;
      b.speed = 0;
      b.y = j.y1;
    }
  }

  /** Up onto a perch: walk to its foot, jump up, settle on top. */
  private climb(b: Beast, dt: number): void {
    const g = b.goal;
    const L = b.life;
    if (!g) {
      // up there: rest (and monkeys hop from deck to deck)
      this.brake(b, dt);
      if (b.species === 'monkey' && b.t > 3 && this.rng.next() < dt * 0.15) {
        const next = this.reachable(b);
        if (next.length) b.goal = next[Math.floor(this.rng.next() * next.length)]!;
      }
      return;
    }
    if (b.perch === g) {
      b.goal = null;
      return;
    }
    const spot = () => {
      let x = g.x;
      let z = g.z;
      for (let k = 0; k < 10; k++) {
        x = g.x + (this.rng.next() - 0.5) * Math.max(0.2, g.hx * 1.4 - b.radius * 2);
        z = g.z + (this.rng.next() - 0.5) * Math.max(0.2, g.hz * 1.4 - b.radius * 2);
        // not where a higher tier stands on this one
        if (!b.info.perches.some((q) => q.y > g.y && Math.abs(x - q.x) < q.hx + b.radius && Math.abs(z - q.z) < q.hz + b.radius)) break;
      }
      return [x, z] as const;
    };
    if (b.perch) {
      // from one perch straight to another
      const [x, z] = spot();
      this.leapTo(b, x, z, g);
      return;
    }
    // walk to the foot of it, then up
    const dx = b.x - g.x;
    const dz = b.z - g.z;
    const ex = g.hx + b.radius + 0.5;
    const ez = g.hz + b.radius + 0.5;
    if (Math.abs(dx) < ex + 0.6 && Math.abs(dz) < ez + 0.6) {
      const [x, z] = spot();
      this.leapTo(b, x, z, g);
      return;
    }
    // the nearest point just outside its edge
    const s = Math.max(Math.abs(dx) / ex, Math.abs(dz) / ez) || 1;
    b.tx = g.x + dx / s;
    b.tz = g.z + dz / s;
    if (this.moveTo(b, L.walk * 1.2, dt) || b.stuck > 2) {
      const [x, z] = spot();
      this.leapTo(b, x, z, g);
    }
  }

  /** The aviary: flying about, then down to a bird table or the ground. */
  private flyAbout(b: Beast, dt: number): void {
    const L = b.life;
    const landing = b.act !== 'fly';
    if (landing && !b.landing) {
      b.landing = true;
      if (b.act === 'perch' && b.goal) {
        b.tx = b.goal.x;
        b.tz = b.goal.z;
        b.fty = b.goal.y;
      } else {
        b.goal = null;
        this.groundSpot(b);
        b.fty = 0;
      }
    }
    const ground = this.heightAt(b.x, b.z);
    const dx = b.tx - b.x;
    const dz = b.tz - b.z;
    const d = Math.hypot(dx, dz);
    const diff = angleTo(b.yaw, Math.atan2(dx, dz));
    const turn = clamp(diff, -2.6 * dt, 2.6 * dt);
    b.turnRate = turn / dt;
    b.yaw += turn;
    const pace = landing ? clamp(d * 1.2, 0.4, L.run) : L.run;
    b.speed = ease(b.speed, pace, 2, dt);
    b.x += Math.sin(b.yaw) * b.speed * dt;
    b.z += Math.cos(b.yaw) * b.speed * dt;
    // close in: straight to the spot (no circling round it)
    if (landing && d < 2) {
      const k = Math.min(1, dt * 2.5);
      b.x += dx * k;
      b.z += dz * k;
    }
    // keep under the dome
    const ox = b.x - AVIARY.x;
    const oz = b.z - AVIARY.z;
    const room = (AVIARY.r - 2) * Math.sqrt(Math.max(0.05, 1 - ((b.fy + 1) / AVIARY.h) ** 2));
    const od = Math.hypot(ox, oz);
    if (od > room) {
      b.x = AVIARY.x + (ox / od) * room;
      b.z = AVIARY.z + (oz / od) * room;
    }
    b.fy = ease(b.fy, b.fty, landing && d < 3 ? 3 : 1.2, dt);
    b.y = ground + b.fy;
    if (landing) {
      if (d < 0.4 && Math.abs(b.fy - b.fty) < 0.2) {
        b.air = false;
        b.landing = false;
        b.perch = b.goal;
        b.goal = null;
        b.fy = 0;
        b.speed = 0;
        b.t = 0;
        b.y = ground + (b.perch ? b.perch.y : 0);
      }
      return;
    }
    if (d < 1.5 || (b.t > 2 && this.rng.next() < dt * 0.4)) this.skyTarget(b);
    if (b.t >= b.dur) this.nextAct(b);
  }

  /** A clear spot on the ground near it to come down on. */
  private groundSpot(b: Beast): void {
    const air = b.air;
    b.air = false;
    for (let k = 0; k < 12; k++) {
      const a = this.rng.next() * Math.PI * 2;
      const r = 2 + this.rng.next() * 6;
      const x = b.x + Math.sin(a) * r;
      const z = b.z + Math.cos(a) * r;
      if (this.valid(b, x, z) && !this.inPool(b, x, z)) {
        b.tx = x;
        b.tz = z;
        b.air = air;
        return;
      }
    }
    b.air = air;
    b.tx = AVIARY.x + 6;
    b.tz = AVIARY.z - 8;
  }

  /** Head for (tx, tz) at `pace`; true when there. */
  private moveTo(b: Beast, pace: number, dt: number): boolean {
    const dx = b.tx - b.x;
    const dz = b.tz - b.z;
    const d = Math.hypot(dx, dz);
    const arrive = 0.35 + b.radius * 0.5;
    if (d < arrive) {
      this.brake(b, dt);
      return true;
    }
    const L = b.life;
    const want = Math.atan2(dx, dz);
    const diff = angleTo(b.yaw, want);
    const rate = L.turn * (pace > L.walk * 1.5 ? 1.5 : 1);
    const turn = clamp(diff, -rate * dt, rate * dt);
    b.turnRate = turn / dt;
    b.yaw += turn;
    const align = Math.max(0, Math.cos(diff));
    // slow down to arrive, and to turn
    const target = Math.min(pace * (0.25 + 0.75 * align), Math.max(L.walk * 0.4, d * 1.5));
    const acc = pace > L.walk * 2 ? 6 : 2.5;
    b.speed += clamp(target - b.speed, -acc * 2 * dt, acc * dt);
    this.step(b, dt);
    return false;
  }

  private brake(b: Beast, dt: number): void {
    b.turnRate = 0;
    if (b.speed <= 0) return;
    b.speed = Math.max(0, b.speed - Math.max(2, b.speed * 3) * dt);
    this.step(b, dt);
  }

  /** Move forward by its speed, if the way is clear (slide along a fence if not). */
  private step(b: Beast, dt: number): void {
    if (b.speed <= 0) return;
    const s = b.speed * dt;
    const nx = b.x + Math.sin(b.yaw) * s;
    const nz = b.z + Math.cos(b.yaw) * s;
    if (b.perch) {
      // stays on top of its perch
      const p = b.perch;
      b.x = clamp(nx, p.x - p.hx * 0.8, p.x + p.hx * 0.8);
      b.z = clamp(nz, p.z - p.hz * 0.8, p.z + p.hz * 0.8);
      return;
    }
    if (this.valid(b, nx, nz)) {
      b.x = nx;
      b.z = nz;
      b.stuck = Math.max(0, b.stuck - dt);
      return;
    }
    if (this.valid(b, nx, b.z)) b.x = nx;
    else if (this.valid(b, b.x, nz)) b.z = nz;
    else {
      b.speed *= 0.5;
      // started inside something (a perch it fell off, say): let it walk out
      if (!this.valid(b, b.x, b.z)) {
        b.x = nx;
        b.z = nz;
      }
    }
    b.stuck += dt;
  }

  /** Keep out of each other's way: push apart those standing on top of each other. */
  private spread(info: PenInfo, dt: number): void {
    const list = info.beasts;
    const n = list.length;
    for (let i = 0; i < n; i++) {
      const a = list[i]!;
      if (a.air || a.jump || a.dist > THINK_R) continue;
      for (let j = i + 1; j < n; j++) {
        const c = list[j]!;
        if (c.air || c.jump || c.perch !== a.perch) continue;
        const dx = c.x - a.x;
        const dz = c.z - a.z;
        const min = (a.radius + c.radius) * 0.8;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min * min) continue;
        const d = Math.sqrt(d2) || 0.01;
        const push = Math.min(min - d, 1) * 0.5 * Math.min(1, dt * 6);
        const ux = d2 > 0 ? dx / d : 1;
        const uz = d2 > 0 ? dz / d : 0;
        // the smaller one gives way more
        const wa = c.radius / (a.radius + c.radius);
        const ax = a.x - ux * push * wa * 2;
        const az = a.z - uz * push * wa * 2;
        const cx = c.x + ux * push * (1 - wa) * 2;
        const cz = c.z + uz * push * (1 - wa) * 2;
        if (a.perch) {
          a.x = ax;
          a.z = az;
          c.x = cx;
          c.z = cz;
          continue;
        }
        if (this.valid(a, ax, az)) {
          a.x = ax;
          a.z = az;
        }
        if (this.valid(c, cx, cz)) {
          c.x = cx;
          c.z = cz;
        }
      }
    }
  }

  // ---- the pose -----------------------------------------------------------------------

  /** Ease its pose towards what it is doing. */
  private pose(b: Beast, dt: number): void {
    const def = b.kind.def;
    const L = def.life;
    const m = def.motion;
    const act = b.act;
    const perchPose = b.perch && act === 'perch' && !b.goal ? (L.perchPose ?? 'idle') : null;
    const doing = perchPose ?? act;
    const rate = 2.6;
    const walkRef = Math.max(0.05, L.walk);
    b.walkA = ease(b.walkA, clamp(b.speed / (walkRef * 0.7), 0, 1), 6, dt);
    b.runA = ease(b.runA, clamp((b.speed - walkRef * 1.2) / Math.max(0.1, L.run - walkRef * 1.2), 0, 1), 4, dt);
    const still = b.speed < walkRef * 0.3 && !b.jump && !b.air;
    b.graze = ease(b.graze, doing === 'graze' && !b.jump ? 1 : 0, rate, dt);
    b.lie = ease(b.lie, doing === 'lie' && still ? 1 : 0, 1.8, dt);
    b.sit = ease(b.sit, (doing === 'sit' || (L.special === 'howl' && act === 'special')) && still ? 1 : 0, 2.2, dt);
    const standing = doing === 'stand' || (act === 'special' && (L.special === 'chest' || (L.special === 'roar' && b.species === 'bear')));
    b.stand = ease(b.stand, standing && still ? 1 : 0, 2.4, dt);
    b.fly = ease(b.fly, b.air ? 1 : 0, 3, dt);
    const flap = act === 'special' && L.special === 'flap';
    b.spec = ease(b.spec, act === 'special' || flap ? 1 : 0, 3, dt);
    b.oneLeg = ease(b.oneLeg, b.species === 'flamingo' && act === 'idle' && still && b.seed > 0.3 ? 1 : 0, 1.5, dt);
    const jawWant = act === 'special' && (L.special === 'roar' || L.special === 'yawn' || L.special === 'howl') ? 0.6 + 0.4 * Math.sin(b.t * 5) : b.species === 'hippo' && b.swim > 0.5 && Math.sin(this.time * 0.3 + b.seed * 9) > 0.96 ? 1 : 0;
    b.jaw = ease(b.jaw, jawWant, 4, dt);
    // a look about now and then, and at her if she is near
    b.lookT -= dt;
    const h = this.hero;
    const hd = Math.hypot(h.x - b.x, h.z - b.z);
    if (hd < 14 && still) b.lookWant = clamp(angleTo(b.yaw, Math.atan2(h.x - b.x, h.z - b.z)), -0.9, 0.9);
    else if (b.lookT <= 0) {
      b.lookT = 2 + this.rng.next() * 5;
      b.lookWant = still ? (this.rng.next() - 0.5) * 1.4 : 0;
    }
    b.look = ease(b.look, b.lookWant, 2, dt);
    // legs turn over with the distance covered
    b.phase += ((b.speed * dt) / Math.max(0.05, m.stride * b.size)) * Math.PI * 2;
    if (b.air) b.phase += dt * 6;
  }

  /** Lay its bones out for this frame: WORLD[i] for each bone it has. */
  private bones(b: Beast): void {
    const kind = b.kind;
    const def = kind.def;
    const m = def.motion;
    const off = kind.off;
    const t = this.time + b.seed * 17;
    const p = b.phase;
    const walk = b.walkA * (1 - b.lie) * (1 - b.sit);
    const run = b.runA;
    const swim = b.swim;
    const fly = b.fly;
    const lie = b.lie;
    const sit = b.sit;
    const stand = b.stand;
    const spec = b.spec;
    const L = def.life;
    RX.fill(0);
    RY.fill(0);
    RZ.fill(0);
    SY.fill(1);

    // ---- the body ----
    const side = b.lyingSide ? lie : 0;
    const belly = m.lie === 'belly' ? lie : 0;
    const sitP = Math.abs(m.sitPitch) * sit;
    const standP = Math.abs(m.standPitch) * stand;
    let bodyRx = -(sitP + standP) + m.lean * walk + m.grazeLean * b.graze + m.swimPitch * swim + 1.45 * belly;
    let bodyRz = side * 1.3 * b.side;
    let bodyRy = 0;
    let dy = -m.lieDrop * lie * (1 - 0.15 * side) - m.lieDrop * 0.45 * sit;
    let lift = 0;
    switch (m.gait) {
      case 'hop': {
        const frac = (((p / (Math.PI * 2)) % 1) + 1) % 1;
        lift = Math.sin(frac * Math.PI) * m.stride * 0.16 * walk * (1 + run * 0.6);
        break;
      }
      case 'biped':
        lift = Math.abs(Math.sin(p)) * m.bob * walk;
        bodyRz += m.waddle * Math.sin(p) * walk;
        break;
      case 'crawl':
        bodyRy = 0.08 * Math.sin(p) * walk;
        bodyRx += 0.08 * Math.sin(p * 2) * walk;
        lift = Math.abs(Math.sin(p)) * m.bob * walk;
        break;
      default:
        lift = Math.abs(Math.sin(p * 2)) * m.bob * walk * (1 + run);
    }
    dy += lift;
    // breathing
    dy += Math.sin(t * 1.6) * 0.008 * def.bodyY;
    // a leap: stretched out, nose up then down
    if (b.jump) {
      const s = clamp(b.jump.t / b.jump.dur, 0, 1);
      bodyRx += (s - 0.5) * 0.5;
    }
    if (fly > 0) {
      bodyRx -= 0.15 * fly;
      bodyRz += clamp(-b.turnRate * 0.35, -0.6, 0.6) * fly;
    }
    RX[BONE.body] = bodyRx;
    RY[BONE.body] = bodyRy;
    RZ[BONE.body] = bodyRz;

    // ---- neck and head ----
    let neck = m.neckRest + m.neckGraze * b.graze;
    let head = m.headRest + m.headGraze * b.graze;
    if (act(b, 'special')) {
      switch (L.special) {
        case 'roar':
          head -= 0.35 * spec;
          break;
        case 'howl':
          neck -= 0.5 * spec;
          head -= 0.8 * spec;
          break;
        case 'yawn':
          head -= 0.5 * spec;
          break;
        case 'bark':
          neck += 0.25 * Math.sin(t * 9) * spec - 0.3 * spec;
          break;
        case 'trumpet':
          head -= 0.25 * spec;
          break;
      }
    }
    // birds peck as they graze
    if (m.gait === 'biped' && b.graze > 0.5) head += 0.25 * Math.max(0, Math.sin(t * 11)) * b.graze;
    if (lie > 0) neck = neck * (1 - 0.35 * lie);
    RX[BONE.neck] = neck - bodyRx * (1 - side);
    RY[BONE.neck] = b.look * (1 - side);
    RX[BONE.head] = head;
    RX[BONE.jaw] = b.jaw * m.jaw;

    // ---- legs ----
    const sw = m.swing * walk * (1 + 0.35 * run) * (1 - swim * 0.5);
    let fl = 0;
    let fr = 0;
    let bl = 0;
    let br = 0;
    if (m.gait === 'hop') {
      const frac = (((p / (Math.PI * 2)) % 1) + 1) % 1;
      bl = br = 0.6 * Math.cos(frac * Math.PI * 2) * walk;
      fl = fr = -0.3 * walk;
    } else if (m.gait === 'crawl') {
      RY[BONE.fl] = sw * Math.sin(p);
      RY[BONE.fr] = sw * Math.sin(p);
      RY[BONE.bl] = -sw * Math.sin(p);
      RY[BONE.br] = -sw * Math.sin(p);
    } else if (m.gait === 'biped') {
      fl = sw * Math.sin(p);
      fr = sw * Math.sin(p + Math.PI);
    } else {
      const g = run;
      fl = sw * Math.sin(p);
      fr = sw * Math.sin(p + Math.PI * (1 - g) + 0.5 * g);
      bl = sw * Math.sin(p + Math.PI);
      br = sw * Math.sin(p + 0.5 * g + Math.PI * (1 - g) + Math.PI * g);
    }
    // lying down: legs folded under (or out in front)
    const front = m.lie === 'sphinx' ? -1.45 : m.lie === 'fold' ? 1.5 : 0;
    const back = m.lie === 'sphinx' || m.lie === 'fold' ? -1.5 : 0;
    const flat = lie * (1 - side);
    fl = fl * (1 - flat) + front * flat;
    fr = fr * (1 - flat) + front * flat;
    bl = bl * (1 - flat) + back * flat;
    br = br * (1 - flat) + back * flat;
    // sitting: haunches down, back legs folded forward; sitting up tall or standing: front legs hang
    const upright = clamp((Math.abs(m.sitPitch) - 0.55) / 0.25, 0, 1) * sit + stand;
    bl = bl * (1 - sit) - 1.3 * sit;
    br = br * (1 - sit) - 1.3 * sit;
    fl = fl * (1 - upright) - 0.45 * upright;
    fr = fr * (1 - upright) - 0.45 * upright;
    // in a leap: front reaching, back pushing
    if (b.jump) {
      const s = clamp(b.jump.t / b.jump.dur, 0, 1);
      const reach = Math.sin(s * Math.PI);
      fl -= 0.7 * reach;
      fr -= 0.7 * reach;
      bl += 0.7 * reach;
      br += 0.7 * reach;
    }
    // flying: legs tucked back
    if (fly > 0 && m.gait === 'biped') {
      fl = fl * (1 - fly) + 1.2 * fly;
      fr = fr * (1 - fly) + 1.2 * fly;
    }
    // the legs hang from the body: take its pitch back off them so they stay upright
    const keep = 1 - lie * (1 - side) - belly;
    RX[BONE.fl] = fl - bodyRx * keep;
    RX[BONE.fr] = fr - bodyRx * keep;
    RX[BONE.bl] = bl - bodyRx * keep;
    RX[BONE.br] = br - bodyRx * keep;
    // a flamingo on one leg: the other tucked up
    if (b.oneLeg > 0.01) {
      RX[BONE.fr] = RX[BONE.fr]! + 0.6 * b.oneLeg;
      SY[BONE.fr] = 1 - 0.6 * b.oneLeg;
    }
    // gorillas beating their chests
    if (act(b, 'special') && L.special === 'chest') {
      RX[BONE.fl] = -1.9 * spec + 0.35 * Math.sin(t * 14) * spec;
      RX[BONE.fr] = -1.9 * spec + 0.35 * Math.sin(t * 14 + Math.PI) * spec;
    }

    // ---- tail ----
    const swish = Math.sin(t * m.tailRate) * m.tailSwish * (1 + walk * 0.5);
    const wave = m.gait === 'crawl' ? -0.3 * Math.sin(p) * walk : 0;
    RX[BONE.tail] = m.tailUp * (1 - run * 0.6) * (1 - lie) - 0.05 * lie;
    RY[BONE.tail] = swish + wave;
    if (b.species === 'monkey') RX[BONE.tail2] = 0.6 + 0.2 * Math.sin(t * 0.9);
    else RY[BONE.tail2] = swish * 0.8 + wave * 1.4;

    // ---- ears, wings, trunk ----
    if (m.earFlap > 0) {
      const e = 0.1 + m.earFlap * (0.35 + 0.65 * spec) * (0.5 + 0.5 * Math.sin(t * (1.4 + spec * 4)));
      RY[BONE.earL] = e;
      RY[BONE.earR] = -e;
    }
    const spread = Math.max(fly, flap(b) * spec);
    if (kind.used[BONE.wingL]) {
      const beat = fly > 0.5 ? Math.sin(t * 11) * 0.55 * (b.speed > 0.5 ? 1 : 0.4) : flap(b) * spec * Math.sin(t * 9) * 0.5 * m.wingFlap;
      const a = spread * 1.45 + beat * Math.max(spread, 0.3) + 0.04;
      RZ[BONE.wingL] = -a;
      RZ[BONE.wingR] = a;
      SY[BONE.wingL] = SY[BONE.wingR] = 1 + 2.2 * spread;
    }
    if (kind.used[BONE.trunk1]) {
      const sway = m.trunk * 0.25 * Math.sin(t * 0.8);
      const up = act(b, 'special') ? spec : act(b, 'swim') && swimStill(b) ? 0.8 : 0;
      RX[BONE.trunk1] = 0.12 + sway - 0.35 * b.graze - 1.35 * up;
      RX[BONE.trunk2] = 0.2 + sway * 0.8 - 0.4 * b.graze - 0.9 * up;
      RX[BONE.trunk3] = 0.25 + sway * 0.6 - 0.5 * b.graze - 0.7 * up;
      RY[BONE.trunk1] = 0.15 * Math.sin(t * 0.5);
    }

    // ---- matrices ----
    // root: where it stands, its heading, its size
    _e.set(0, b.yaw, 0);
    _q.setFromEuler(_e);
    WORLD[0]!.compose(_p.set(b.x, b.y, b.z), _q, _s.set(b.size, b.size, b.size));
    for (let i = 1; i < NB; i++) {
      if (!kind.used[i]) continue;
      _e.set(RX[i]!, RY[i]!, RZ[i]!);
      _q.setFromEuler(_e);
      _p.set(off[i * 3]!, off[i * 3 + 1]!, off[i * 3 + 2]!);
      if (i === BONE.body) {
        // the body turns about its back hips when it sits or stands up, about its middle otherwise
        _p.y += dy;
        const w = clamp((sitP + standP + m.lean * walk + m.grazeLean * b.graze) / (Math.abs(bodyRx) + 1e-3), 0, 1) * (1 - swim) * (1 - belly);
        const [px, py, pz] = kind.pivot;
        _v.set(px * w, py * w, pz * w);
        _p2.copy(_v).applyQuaternion(_q);
        _p.add(_v).sub(_p2);
      }
      _s.set(1, SY[i]!, 1);
      // a front leg reaches down to the ground when the body leans or sits
      if ((i === BONE.fl || i === BONE.fr) && m.gait === 'trot' && kind.used[BONE.bl]) {
        const parent = WORLD[BONE.body]!;
        _v.set(_p.x, _p.y, _p.z).applyMatrix4(parent);
        const reach = (_v.y - b.y) / b.size;
        const want = clamp(reach / kind.legLen, 0.4, 1.8);
        const k = (1 - upright) * (1 - lie) * (1 - swim) * (b.jump ? 0 : 1);
        _s.y = SY[i]! * (1 + (want - 1) * k);
      }
      _m.compose(_p, _q, _s);
      WORLD[i]!.multiplyMatrices(WORLD[PARENT[i]!]!, _m);
    }
  }

  // ---- drawing ------------------------------------------------------------------------

  private draw(f: ZooFrame): void {
    const cam = f.camera;
    cam.updateMatrixWorld();
    _pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pv);
    const counts = [0, 0, 0];
    const meshes = this.meshes;
    const mats = meshes.map((m) => m.instanceMatrix.array as Float32Array);
    const cols = meshes.map((m) => m.instanceColor!.array as Float32Array);
    const caps = meshes.map((m) => m.instanceMatrix.count);
    let drawn = 0;
    for (const b of this.all) {
      const kind = b.kind;
      const range = f.range * kind.drawScale;
      b.drawn = false;
      if (b.dist > range) continue;
      const r = kind.height * b.size;
      _sphere.center.set(b.x, b.y + r * 0.5, b.z);
      _sphere.radius = r + 1;
      if (!_frustum.intersectsSphere(_sphere)) continue;
      b.drawn = true;
      drawn++;
      this.bones(b);
      const near = b.dist < DETAIL_R * kind.drawScale;
      const parts = kind.def.parts;
      for (let k = 0; k < parts.length; k++) {
        const part = parts[k]!;
        if (part.detail && !near) continue;
        if (part.coat !== undefined && part.coat !== b.coatIdx) continue;
        const prim = part.prim;
        const i = counts[prim]!;
        if (i >= caps[prim]!) continue;
        counts[prim] = i + 1;
        _b.multiplyMatrices(WORLD[part.bone]!, kind.partMat[k]!);
        _b.toArray(mats[prim]!, i * 16);
        const c = cols[prim]!;
        c[i * 3] = b.colors[k * 3]!;
        c[i * 3 + 1] = b.colors[k * 3 + 1]!;
        c[i * 3 + 2] = b.colors[k * 3 + 2]!;
      }
    }
    this.drawnN = drawn;
    meshes.forEach((m, k) => {
      m.count = counts[k]!;
      m.visible = counts[k]! > 0;
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor!.needsUpdate = true;
    });
  }
}

const act = (b: Beast, a: Act) => b.act === a;
const flap = (b: Beast) => (b.act === 'special' && b.life.special === 'flap' ? 1 : 0);
const swimStill = (b: Beast) => b.speed < 0.2;
