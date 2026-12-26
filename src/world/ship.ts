// The Big Biscuit: a container ship moored along the docks' south quay, made
// to be climbed on. Its stern ramp comes down onto the west quay, so she can
// drive aboard; a lane runs the length of the deck to a ramp up onto the
// forecastle, which has a helicopter pad; the container stacks step up a
// tier at a time, with crates to jump onto in between, so she can climb
// them; and a zigzag stair climbs the back of the superstructure to the
// bridge, where the wheelhouse has a horn to sound and the wings are high
// enough to jump off under the parachute. Bow east, stern west.
//
// Everything solid has a box collider (the bow a convex hull), and the
// geometry merges into tiles like the rest of the town, so the whole ship is
// a few draw calls: its tiles, its name boards and the turning radar.

import { Group, Matrix4, Mesh, Quaternion, Vector3 } from 'three';
import { PALETTE } from '../config/palette';
import { GROUPS, RAPIER, type Physics } from '../core/physics';
import { Rng } from '../core/rng';
import type { Lot } from './buildings';
import { ChunkBuilder, GeoBuilder, SURFACES, type BoxOpts, type Surface } from './geo';
import { SEED, SHIP } from './layout';
import { worldMaterial } from './materials';
import { SignBuilder, type SignAtlas } from './signs';

const HULL = 0x26375a;
const BOOT = 0x9c3b2e;
const DECK = 0x6f7d6c;
const WHITE = 0xefebe1;
const STEEL = 0x858b93;
const RAIL = 0xe6e0d2;
const CRATE = 0xb48a52;
const DARK = 0x2b2f36;
const ROPE = 0xd9c9a0;
const GLASS = 0x9ab8c8;
/** Where the hull's red bottom paint meets the navy, just above the sea. */
const BOOT_TOP = 0.8;
const KEEL = -5;
/** The stem at the waterline (it rakes forward to SHIP.tip at the deck). */
const STEM_FOOT = 346;
const TIER = 2.6;
const BOX_W = 2.45;
/** Container rows across the deck: the first one's middle, and the spacing. */
const ROW0 = 81.6;
const ROW = 2.65;
/**
 * Container bays: the west end of each (12 m long, a metre apart), and the
 * stack heights in tiers, north row first. Neighbours differ by a tier at
 * most where she is meant to climb, and a crate goes wherever one is a tier
 * lower, so every stack can be reached from the deck.
 */
export const BAYS: readonly (readonly [x: number, tiers: readonly number[]])[] = [
  [211, [1, 2, 2, 3, 2, 1]],
  [224, [2, 3, 3, 4, 3, 2]],
  [237, [1, 2, 3, 4, 4, 3]],
  [250, [1, 1, 2, 3, 2, 1]],
  [286, [1, 2, 3, 3, 2, 1]],
  [299, [2, 2, 3, 4, 3, 2]],
  [312, [1, 1, 2, 2, 1, 1]],
];
/** The stair tower on the back of the superstructure: its columns and landings. */
const STAIR = { x0: 265, xm: 266.5, x1: 268, zn: 81, zn1: 82.6, zs: 89.4, zs1: 91, rise: 1.5, flights: 10 };
/** Where the forecastle ramp starts on the north lane. */
const FORE_RAMP = 314;
/** The top of a stack of n tiers in bay b, row k (the deck for none). */
export function stackTop(n: number): number {
  return SHIP.deck + n * TIER;
}
/** The middle of row k. */
export function rowZ(k: number): number {
  return ROW0 + k * ROW;
}

const _Z = new Vector3(0, 0, 1);
const _X = new Vector3(1, 0, 0);
const _Y = new Vector3(0, 1, 0);

export class Ship {
  readonly root = new Group();
  /** The hull's footprint, for the maps. */
  readonly lots: Lot[] = [];
  /** Floors among the containers (stack tops and crate tops), for the climbing test. */
  readonly stands: { x0: number; x1: number; z0: number; z1: number; y: number }[] = [];
  private g = new ChunkBuilder(120);
  private body: RAPIER.RigidBody;
  private rng = new Rng(SEED ^ 0x5b1c);
  private radar: Mesh;
  private names = new SignBuilder();

  /** `quayY`: the height of the west quay, where the stern ramp comes down. */
  constructor(
    private physics: Physics,
    private quayY: number,
    atlas: SignAtlas | null,
  ) {
    this.body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    this.hull();
    this.sternRamp();
    this.foreRamp();
    this.containers();
    this.stairs();
    this.superstructure();
    this.funnel();
    this.forecastle();
    this.moorings();
    if (atlas) this.nameBoards(atlas);
    this.radar = this.scanner();
    for (const m of this.g.meshes(worldMaterial())) {
      m.castShadow = true;
      m.receiveShadow = true;
      this.root.add(m);
    }
    const boards = atlas ? this.names.build(atlas.material) : null;
    if (boards) this.root.add(boards);
    this.root.add(this.radar);
    this.lots.push({
      x: (SHIP.stern + SHIP.tip) / 2,
      z: (SHIP.z0 + SHIP.z1) / 2,
      yaw: 0,
      w: SHIP.tip - SHIP.stern,
      d: SHIP.z1 - SHIP.z0,
      y0: SHIP.deck,
      yb: KEEL,
      district: 'docks',
      street: false,
      floors: 1,
      height: 18,
    });
  }

  /** The radar turns. */
  update(dt: number): void {
    this.radar.rotation.y += dt * 1.1;
  }

  /** Somewhere on board, above the deck (a car reset here is put upright where it is). */
  onDeck(x: number, y: number, z: number): boolean {
    return x > SHIP.stern && x < SHIP.tip && z > SHIP.z0 && z < SHIP.z1 && y > SHIP.deck - 1;
  }

  /** Standing in the wheelhouse, where the horn is. */
  inWheelhouse(x: number, y: number, z: number): boolean {
    const w = SHIP.wheelhouse;
    return x > w.x0 && x < w.x1 && z > w.z0 && z < w.z1 && y > SHIP.bridge.y - 0.5 && y < SHIP.bridge.y + 3;
  }

  // ---- helpers -------------------------------------------------------------------

  private collider(x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw = 0): void {
    this.colliderQ(x, y, z, sx, sy, sz, new Quaternion(0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)));
  }

  private colliderQ(x: number, y: number, z: number, sx: number, sy: number, sz: number, q: Quaternion): void {
    this.physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2)
        .setTranslation(x, y, z)
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
        .setFriction(0.8)
        .setCollisionGroups(GROUPS.static),
      this.body,
    );
  }

  private box(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, o: BoxOpts = {}, yaw = 0): void {
    this.g.at(x, z).box(x, y, z, sx, sy, sz, color, o, yaw);
  }

  private solid(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, surf: Surface = SURFACES.paint, yaw = 0): void {
    this.box(x, y, z, sx, sy, sz, color, { surf }, yaw);
    this.collider(x, y, z, sx, sy, sz, yaw);
  }

  /**
   * A sloping slab whose top runs from a to b (along x or along z), `width`
   * across and `thick` deep, with a collider to match: ramps, stair flights
   * and the rails beside them.
   */
  private slope(a: Vector3, b: Vector3, width: number, thick: number, color: number, surf: Surface): void {
    const alongX = Math.abs(b.x - a.x) > Math.abs(b.z - a.z);
    if ((alongX ? b.x - a.x : b.z - a.z) < 0) [a, b] = [b, a];
    const run = alongX ? b.x - a.x : b.z - a.z;
    const rise = b.y - a.y;
    const len = Math.hypot(run, rise);
    const q = new Quaternion().setFromAxisAngle(alongX ? _Z : _X, alongX ? Math.atan2(rise, run) : -Math.atan2(rise, run));
    const sx = alongX ? len : width;
    const sz = alongX ? width : len;
    // the top face's middle is halfway along; the box's middle is half its depth below that, along its own up
    const c = new Vector3()
      .addVectors(a, b)
      .multiplyScalar(0.5)
      .addScaledVector(_Y.clone().applyQuaternion(q), -thick / 2);
    const g = this.g.at(c.x, c.z);
    g.push(new Matrix4().compose(c, q, new Vector3(1, 1, 1)));
    g.box(0, 0, 0, sx, thick, sz, color, { surf });
    g.pop();
    this.colliderQ(c.x, c.y, c.z, sx, thick, sz, q);
  }

  /** Both faces of a flat four-sided patch (the bow's sides). */
  private face(g: GeoBuilder, a: Vector3, b: Vector3, c: Vector3, d: Vector3, color: number): void {
    g.tri(a, b, c, color, 0, undefined, undefined, SURFACES.paint);
    g.tri(a, c, d, color, 0, undefined, undefined, SURFACES.paint);
    g.tri(a, c, b, color, 0, undefined, undefined, SURFACES.paint);
    g.tri(a, d, c, color, 0, undefined, undefined, SURFACES.paint);
  }

  /** A rope or a wire: a thin flat ribbon, both faces. */
  private line(a: Vector3, b: Vector3, w: number, color: number): void {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l = Math.hypot(dx, dz) || 1;
    const sx = (-dz / l) * w * 0.5;
    const sz = (dx / l) * w * 0.5;
    const a0 = new Vector3(a.x - sx, a.y, a.z - sz);
    const a1 = new Vector3(a.x + sx, a.y, a.z + sz);
    const b0 = new Vector3(b.x - sx, b.y, b.z - sz);
    const b1 = new Vector3(b.x + sx, b.y, b.z + sz);
    const g = this.g.at((a.x + b.x) / 2, (a.z + b.z) / 2);
    g.tri(a0, b0, b1, color, 0, undefined, undefined, SURFACES.fabric);
    g.tri(a0, b1, a1, color, 0, undefined, undefined, SURFACES.fabric);
    g.tri(a0, b1, b0, color, 0, undefined, undefined, SURFACES.fabric);
    g.tri(a0, a1, b1, color, 0, undefined, undefined, SURFACES.fabric);
  }

  /** A guard rail from a to b at deck height y: posts, a top rail and a mid rail, and a collider. */
  private railing(ax: number, az: number, bx: number, bz: number, y: number, h = 1.1): void {
    const len = Math.hypot(bx - ax, bz - az);
    const yaw = Math.atan2(bx - ax, bz - az);
    const mx = (ax + bx) / 2;
    const mz = (az + bz) / 2;
    this.box(mx, y + h, mz, 0.08, 0.08, len, RAIL, { surf: SURFACES.steel }, yaw);
    this.box(mx, y + h / 2, mz, 0.05, 0.05, len, RAIL, { surf: SURFACES.steel }, yaw);
    const n = Math.max(1, Math.round(len / 1.8));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      this.box(ax + (bx - ax) * t, y + h / 2, az + (bz - az) * t, 0.07, h, 0.07, RAIL, { surf: SURFACES.steel });
    }
    this.collider(mx, y + h / 2, mz, 0.14, h, len, yaw);
  }

  /** A window: lit after dark, not all at once. */
  private window(x: number, y: number, z: number, facesX: boolean, w = 1.3, h = 1.0): void {
    const glow = 0.25 + this.rng.next() * 0.7;
    this.box(x, y, z, facesX ? 0.06 : w, h, facesX ? w : 0.06, GLASS, { surf: SURFACES.glass, glow });
  }

  /** A crate to jump onto, standing on y. */
  private crate(x: number, y: number, z: number): void {
    this.solid(x, y + 0.6, z, 1.2, 1.2, 1.2, CRATE, SURFACES.wood);
    this.stands.push({ x0: x - 0.6, x1: x + 0.6, z0: z - 0.6, z1: z + 0.6, y: y + 1.2 });
  }

  // ---- the hull -------------------------------------------------------------------

  private hull(): void {
    const { stern: xs, fore: xf, bow: xb, tip, z0, z1, deck: d, foreDeck: f } = SHIP;
    const zc = (z0 + z1) / 2;
    const w = z1 - z0;
    // red bottom paint, then navy topsides with the deck on top; the forecastle stands 2.6 m higher
    this.box((xs + xb) / 2, (KEEL + BOOT_TOP) / 2, zc, xb - xs, BOOT_TOP - KEEL, w, BOOT, { surf: SURFACES.paint, skipTop: true });
    this.box((xs + xf) / 2, (BOOT_TOP + d) / 2, zc, xf - xs, d - BOOT_TOP, w, HULL, { surf: SURFACES.paint, topColor: DECK, topSurf: SURFACES.metal, skipBottom: true });
    this.box((xf + xb) / 2, (BOOT_TOP + f) / 2, zc, xb - xf, f - BOOT_TOP, w, HULL, { surf: SURFACES.paint, topColor: DECK, topSurf: SURFACES.metal, skipBottom: true });
    this.collider((xs + xf) / 2, (KEEL + d) / 2, zc, xf - xs, d - KEEL, w);
    this.collider((xf + xb) / 2, (KEEL + f) / 2, zc, xb - xf, f - KEEL, w);
    // a white line where the paint changes, all along both sides
    for (const z of [z0 - 0.02, z1 + 0.02]) this.box((xs + xb) / 2, BOOT_TOP + 0.08, z, xb - xs, 0.16, 0.04, WHITE, { surf: SURFACES.paint });

    // the bow: a wedge out to a raked stem, red below and navy above
    const P0 = new Vector3(xb, KEEL, z0);
    const P1 = new Vector3(xb, KEEL, z1);
    const Pt = new Vector3(STEM_FOOT, KEEL, zc);
    const Q0 = new Vector3(xb, f, z0);
    const Q1 = new Vector3(xb, f, z1);
    const Qt = new Vector3(tip, f, zc);
    const at = (a: Vector3, b: Vector3, y: number) => a.clone().lerp(b, (y - a.y) / (b.y - a.y));
    const g = this.g.at(xb + 8, zc);
    for (const [P, Q] of [
      [P0, Q0],
      [P1, Q1],
    ] as const) {
      const W = at(P, Q, BOOT_TOP);
      const Wt = at(Pt, Qt, BOOT_TOP);
      this.face(g, P, Pt, Wt, W, BOOT);
      this.face(g, W, Wt, Qt, Q, HULL);
    }
    g.tri(Q0, Q1, Qt, DECK, 0, undefined, undefined, SURFACES.metal);
    const hullDesc = RAPIER.ColliderDesc.convexHull(new Float32Array([P0, P1, Pt, Q0, Q1, Qt].flatMap((p) => [p.x, p.y, p.z])));
    if (hullDesc) this.physics.world.createCollider(hullDesc.setFriction(0.8).setCollisionGroups(GROUPS.static), this.body);

    // bulwarks round the deck: the north side stops where the forecastle ramp starts
    const bh = 1.1;
    const bt = 0.3;
    const r = SHIP.ramp;
    this.solid((xs + FORE_RAMP) / 2, d + bh / 2, z0 + bt / 2, FORE_RAMP - xs, bh, bt, HULL);
    this.solid((xs + xf) / 2, d + bh / 2, z1 - bt / 2, xf - xs, bh, bt, HULL);
    // the stern, open for the ramp
    this.solid(xs + bt / 2, d + bh / 2, (z0 + r.z0) / 2, bt, bh, r.z0 - z0, HULL);
    this.solid(xs + bt / 2, d + bh / 2, (r.z1 + z1) / 2, bt, bh, z1 - r.z1, HULL);
    // the forecastle's sides and the two edges of the bow
    this.solid((xf + xb) / 2, f + bh / 2, z0 + bt / 2, xb - xf, bh, bt, HULL);
    this.solid((xf + xb) / 2, f + bh / 2, z1 - bt / 2, xb - xf, bh, bt, HULL);
    for (const side of [1, -1]) {
      const az = side > 0 ? z0 + bt / 2 : z1 - bt / 2;
      const bx = tip - 0.4;
      const len = Math.hypot(bx - xb, zc - az);
      this.solid((xb + bx) / 2, f + bh / 2, (az + zc) / 2, bt, bh, len, HULL, SURFACES.paint, Math.atan2(bx - xb, zc - az));
    }
    // yellow lines down the lane, the way the crew walks
    for (const z of [z0 + 1.0, rowZ(0) - BOX_W / 2 - 0.6]) this.box((xs + FORE_RAMP) / 2, d + 0.015, z, FORE_RAMP - xs - 2, 0.02, 0.14, PALETTE.roadLineYellow, { surf: SURFACES.paint });
  }

  // ---- ramps -------------------------------------------------------------------

  /** The stern ramp, down onto the west quay, wide enough to drive up, with a post and a wire either side. */
  private sternRamp(): void {
    const r = SHIP.ramp;
    const xs = SHIP.stern;
    const d = SHIP.deck;
    const zc = (r.z0 + r.z1) / 2;
    const foot = this.quayY + 0.02;
    this.slope(new Vector3(r.x, foot, zc), new Vector3(xs, d, zc), r.z1 - r.z0, 0.45, STEEL, SURFACES.steel);
    for (const z of [r.z0 + 0.15, r.z1 - 0.15]) this.slope(new Vector3(r.x, foot + 1, z), new Vector3(xs, d + 1, z), 0.3, 1.45, PALETTE.marmalade, SURFACES.paint);
    for (const [z, rz] of [
      [r.z0 - 0.9, r.z0 + 0.15],
      [r.z1 + 0.9, r.z1 - 0.15],
    ] as const) {
      this.solid(xs + 1.2, d + 4.5, z, 0.8, 9, 0.8, PALETTE.marmalade);
      this.line(new Vector3(xs + 1.2, d + 8.8, z), new Vector3(r.x + 2, foot + 1.1, rz), 0.12, DARK);
    }
  }

  /** A ramp up the north lane onto the forecastle, with rails both sides. */
  private foreRamp(): void {
    const { z0, deck: d, foreDeck: f, fore: xf } = SHIP;
    const za = z0 + 0.3;
    const zb = rowZ(0) - BOX_W / 2 - 0.9;
    const zc = (za + zb) / 2;
    this.slope(new Vector3(FORE_RAMP, d, zc), new Vector3(xf, f, zc), zb - za, 0.4, DECK, SURFACES.metal);
    for (const z of [z0 + 0.15, zb - 0.15]) this.slope(new Vector3(FORE_RAMP, d + 1.1, z), new Vector3(xf, f + 1.1, z), 0.3, 1.5, HULL, SURFACES.paint);
  }

  // ---- cargo -------------------------------------------------------------------

  /** The container stacks, a collider per stack, and crates to climb them by. */
  private containers(): void {
    const d = SHIP.deck;
    const cols = PALETTE.container;
    const height = (b: number, k: number): number => (b < 0 || b >= BAYS.length ? -1 : (BAYS[b]![1][k] ?? -1));
    // bays a metre apart are neighbours; across the superstructure they are not
    const joined = (a: number, b: number) => a >= 0 && b < BAYS.length && BAYS[b]![0] - BAYS[a]![0] === 13;
    BAYS.forEach(([x0, tiers], b) => {
      tiers.forEach((n, k) => {
        const zc = rowZ(k);
        const cx = x0 + 6;
        for (let t = 0; t < n; t++) this.box(cx, d + t * TIER + TIER / 2, zc, 12, TIER - 0.03, BOX_W, this.rng.pick(cols), { surf: SURFACES.metal, ao: 0.15 });
        this.collider(cx, d + (n * TIER) / 2, zc, 12, n * TIER, BOX_W);
        const top = stackTop(n);
        this.stands.push({ x0, x1: x0 + 12, z0: zc - BOX_W / 2, z1: zc + BOX_W / 2, y: top });
        // a crate on top, at the edge facing any neighbour a tier higher
        if (height(b, k - 1) === n + 1) this.crate(cx - 3 + (k % 2) * 6, top, zc - BOX_W / 2 + 0.65);
        if (height(b, k + 1) === n + 1) this.crate(cx + 3 - (k % 2) * 6, top, zc + BOX_W / 2 - 0.65);
        if (joined(b - 1, b) && height(b - 1, k) === n + 1) this.crate(x0 + 0.7, top, zc);
        if (joined(b, b + 1) && height(b + 1, k) === n + 1) this.crate(x0 + 11.3, top, zc);
        // and one on the deck in front of any single container on the open side of a bay
        if (n !== 1) return;
        if (k === 0) this.crate(x0 + 1, d, zc - BOX_W / 2 - 0.65);
        if (k === tiers.length - 1) this.crate(x0 + 1, d, zc + BOX_W / 2 + 0.65);
        if (!joined(b - 1, b)) this.crate(x0 - 0.7, d, zc);
        if (!joined(b, b + 1)) this.crate(x0 + 12.7, d, zc);
      });
    });
  }

  // ---- the superstructure ---------------------------------------------------------

  /**
   * A zigzag stair up the back of the superstructure: ten flights of 1.5 m,
   * the odd ones up the outer column northwards and the even ones up the
   * inner column southwards, with a landing at each end; a cage of rails
   * round the outside. It starts from the deck at the south end and comes out
   * on the bridge deck, by the wheelhouse door.
   */
  private stairs(): void {
    const s = STAIR;
    const d = SHIP.deck;
    for (let i = 0; i < s.flights; i++) {
      const y0 = d + i * s.rise;
      const y1 = y0 + s.rise;
      const outer = i % 2 === 0;
      const xc = outer ? (s.x0 + s.xm) / 2 : (s.xm + s.x1) / 2;
      this.slope(new Vector3(xc, y0, outer ? s.zs : s.zn1), new Vector3(xc, y1, outer ? s.zn1 : s.zs), s.xm - s.x0, 0.25, STEEL, SURFACES.steel);
      const lz = outer ? (s.zn + s.zn1) / 2 : (s.zs + s.zs1) / 2;
      this.solid((s.x0 + s.x1) / 2, y1 - 0.125, lz, s.x1 - s.x0, 0.25, s.zn1 - s.zn, STEEL, SURFACES.steel);
    }
    // the cage: a rail at every landing's height on the three open sides, and colliders over the whole height
    const top = d + s.flights * s.rise;
    for (let y = d + s.rise; y <= top + 0.01; y += s.rise) {
      this.box(s.x0 - 0.05, y + 1.0, (s.zn + s.zs1) / 2, 0.07, 0.07, s.zs1 - s.zn, RAIL, { surf: SURFACES.steel });
      this.box((s.x0 + s.x1) / 2, y + 1.0, s.zn - 0.05, s.x1 - s.x0, 0.07, 0.07, RAIL, { surf: SURFACES.steel });
      if (y > d + s.rise + 0.01) this.box((s.x0 + s.x1) / 2, y + 1.0, s.zs1 + 0.05, s.x1 - s.x0, 0.07, 0.07, RAIL, { surf: SURFACES.steel });
    }
    for (const [x, z] of [
      [s.x0 - 0.05, s.zn - 0.05],
      [s.x0 - 0.05, s.zs1 + 0.05],
    ])
      this.box(x, (d + top + 1.1) / 2, z, 0.12, top + 1.1 - d, 0.12, RAIL, { surf: SURFACES.steel });
    const cageY0 = d + s.rise + 0.2;
    const cageY1 = top + 1.1;
    this.collider(s.x0 - 0.05, (cageY0 + cageY1) / 2, (s.zn + s.zs1) / 2, 0.12, cageY1 - cageY0, s.zs1 - s.zn);
    this.collider((s.x0 + s.x1) / 2, (cageY0 + cageY1) / 2, s.zn - 0.05, s.x1 - s.x0, cageY1 - cageY0, 0.12);
    // the south side stays open at the bottom, where she walks in under the first landing
    const southY0 = d + 2 * s.rise + 0.2;
    this.collider((s.x0 + s.x1) / 2, (southY0 + cageY1) / 2, s.zs1 + 0.05, s.x1 - s.x0, cageY1 - southY0, 0.12);
  }

  /** Five white decks, the bridge deck on top with its wings, and the wheelhouse. */
  private superstructure(): void {
    const B = SHIP.bridge;
    const W = SHIP.wheelhouse;
    const d = SHIP.deck;
    const z0 = 80.5;
    const z1 = 97.5;
    const wing = SHIP.z0 + 0.4;
    // the block itself, and the north wing out over the lane
    this.box((B.x0 + B.x1) / 2, (d + B.y) / 2, (z0 + z1) / 2, B.x1 - B.x0, B.y - d, z1 - z0, WHITE, { surf: SURFACES.paint, topColor: 0x55707a });
    this.collider((B.x0 + B.x1) / 2, (d + B.y) / 2, (z0 + z1) / 2, B.x1 - B.x0, B.y - d, z1 - z0);
    this.box((B.x0 + B.x1) / 2, B.y - 0.2, (wing + z0) / 2, B.x1 - B.x0, 0.4, z0 - wing, WHITE, { surf: SURFACES.paint, topColor: 0x55707a });
    this.collider((B.x0 + B.x1) / 2, B.y - 0.2, (wing + z0) / 2, B.x1 - B.x0, 0.4, z0 - wing);
    // windows on every deck, and doors onto the stair landings
    for (let L = 0; L < 5; L++) {
      const wy = d + L * 3 + 1.7;
      for (let j = 0; j < 7; j++) this.window(B.x1 + 0.03, wy, 82 + j * 2.25, true);
      for (let j = 0; j < 5; j++) {
        this.window(269.4 + j * 2.3, wy, z0 - 0.03, false);
        this.window(269.4 + j * 2.3, wy, z1 + 0.03, false);
      }
      for (const z of [93.2, 95.6]) this.window(B.x0 - 0.03, wy, z, true, 1.2);
      if (L > 0) this.box(B.x0 - 0.03, d + L * 3 + 1.05, (STAIR.zs + STAIR.zs1) / 2, 0.06, 2.1, 1.0, DARK, { surf: SURFACES.paint });
    }

    // the wheelhouse: a white base, glass all round, a white top; doors onto both wings and the stairs
    const y = B.y;
    const t = 0.3;
    const wall = (ax: number, az: number, bx: number, bz: number) => {
      const alongX = Math.abs(bx - ax) > Math.abs(bz - az);
      const len = alongX ? bx - ax : bz - az;
      const mx = (ax + bx) / 2;
      const mz = (az + bz) / 2;
      const sx = alongX ? len : t;
      const sz = alongX ? t : len;
      this.box(mx, y + 0.5, mz, sx, 1.0, sz, WHITE, { surf: SURFACES.paint });
      this.box(mx, y + 1.95, mz, alongX ? len : t * 0.6, 1.9, alongX ? t * 0.6 : len, GLASS, { surf: SURFACES.glass, glow: 0.6 });
      this.box(mx, y + 3.05, mz, sx, 0.3, sz, WHITE, { surf: SURFACES.paint });
      this.collider(mx, y + 1.6, mz, sx, 3.2, sz);
    };
    const lintel = (ax: number, az: number, bx: number, bz: number) => {
      const alongX = Math.abs(bx - ax) > Math.abs(bz - az);
      this.box((ax + bx) / 2, y + 2.8, (az + bz) / 2, alongX ? bx - ax : t, 0.8, alongX ? t : bz - az, WHITE, { surf: SURFACES.paint });
    };
    const door = { x0: 276, x1: 277.6 };
    // north and south, a door each onto the wings
    for (const z of [W.z0 + t / 2, W.z1 - t / 2]) {
      wall(W.x0, z, door.x0, z);
      wall(door.x1, z, W.x1, z);
      lintel(door.x0, z, door.x1, z);
    }
    // the back, with the door from the stairs
    const bx = W.x0 + t / 2;
    wall(bx, W.z0, bx, STAIR.zs - 0.2);
    wall(bx, STAIR.zs1, bx, W.z1);
    lintel(bx, STAIR.zs - 0.2, bx, STAIR.zs1);
    // the front, all glass over the containers
    wall(W.x1 - t / 2, W.z0, W.x1 - t / 2, W.z1);
    this.solid((W.x0 + W.x1) / 2, y + 3.35, (W.z0 + W.z1) / 2, W.x1 - W.x0 + 0.4, 0.3, W.z1 - W.z0 + 0.4, WHITE);
    // the console under the front windows, its screens, and the wheel
    this.solid(W.x1 - 1.1, y + 0.52, (W.z0 + W.z1) / 2, 1.2, 1.04, 13, DARK, SURFACES.metal);
    for (let k = 0; k < 6; k++) this.box(W.x1 - 1.2, y + 1.06, W.z0 + 3 + k * 2.2, 0.6, 0.03, 1.1, 0x4fd0ff, { surf: SURFACES.glass, glow: -0.9 });
    this.solid(W.x1 - 3, y + 0.5, (W.z0 + W.z1) / 2, 0.5, 1.0, 0.5, DARK, SURFACES.metal);
    this.g.at(W.x1 - 3, (W.z0 + W.z1) / 2).cylinder(W.x1 - 3.3, y + 1.15, (W.z0 + W.z1) / 2, 0.42, 0.08, 12, PALETTE.boardwalk, 'x');

    // rails round the bridge deck's edges, open where the stairs come out
    const xe = B.x1 - 0.1;
    const xw = B.x0 + 0.1;
    this.railing(B.x0, wing + 0.1, B.x1, wing + 0.1, y);
    this.railing(B.x0, z1 - 0.1, B.x1, z1 - 0.1, y);
    this.railing(xe, wing, xe, W.z0, y);
    this.railing(xe, W.z1, xe, z1, y);
    this.railing(xw, wing, xw, STAIR.zs, y);
    this.railing(xw, STAIR.zs1, xw, z1, y);
    // red to port, green to starboard, white floodlights over the containers
    this.box(274, y + 1.4, wing + 0.1, 0.35, 0.35, 0.35, 0xff3a30, { surf: SURFACES.lamp, glow: -0.95 });
    this.box(274, y + 1.4, z1 - 0.1, 0.35, 0.35, 0.35, 0x30ff6a, { surf: SURFACES.lamp, glow: -0.95 });
    for (const z of [74, 82, 90]) this.box(B.x1 + 0.15, y - 0.5, z, 0.3, 0.4, 0.8, 0xfff2c8, { surf: SURFACES.lamp, glow: -0.8 });

    // the radar mast on the roof
    const rx = W.x0 + 2.5;
    const rz = (W.z0 + W.z1) / 2;
    this.g.at(rx, rz).cylinder(rx, y + 3.5 + 2, rz, 0.15, 4, 8, STEEL);
    this.box(rx, y + 6.6, rz, 0.15, 0.15, 3.4, STEEL, { surf: SURFACES.steel });
    for (const z of [rz - 1.7, rz + 1.7]) this.box(rx, y + 6.8, z, 0.25, 0.25, 0.25, 0xfff6e0, { surf: SURFACES.lamp, glow: -0.95 });
  }

  /** The radar scanner, turning on top of the mast. */
  private scanner(): Mesh {
    const g = new GeoBuilder();
    g.box(0, 0, 0, 0.45, 0.32, 4.4, DARK, { surf: SURFACES.metal });
    g.box(0, -0.3, 0, 0.35, 0.3, 0.35, DARK, { surf: SURFACES.metal });
    const m = new Mesh(g.build(), worldMaterial());
    const W = SHIP.wheelhouse;
    m.position.set(W.x0 + 2.5, SHIP.bridge.y + 7.9, (W.z0 + W.z1) / 2);
    m.castShadow = true;
    return m;
  }

  /** The funnel, marmalade with a navy band, just forward of the superstructure. */
  private funnel(): void {
    const d = SHIP.deck;
    const x0 = 280.6;
    const x1 = 284.4;
    const z0 = 84;
    const z1 = 94;
    const top = 30;
    const mx = (x0 + x1) / 2;
    const mz = (z0 + z1) / 2;
    this.solid(mx, (d + top) / 2, mz, x1 - x0, top - d, z1 - z0, PALETTE.marmalade);
    this.box(mx, 26, mz, x1 - x0 + 0.12, 2, z1 - z0 + 0.12, HULL, { surf: SURFACES.paint });
    this.box(mx, top - 0.3, mz, x1 - x0 + 0.12, 0.6, z1 - z0 + 0.12, DARK, { surf: SURFACES.paint });
    for (const z of [mz - 2, mz + 2]) this.g.at(mx, z).cylinder(mx, top + 0.8, z, 0.45, 1.6, 10, DARK);
  }

  // ---- the forecastle -------------------------------------------------------------

  /** A helicopter pad, two anchor windlasses, bollards and the foremast. */
  private forecastle(): void {
    const f = SHIP.foreDeck;
    const { x, z } = SHIP.pad;
    const g = this.g.at(x, z);
    const y = f + 0.02;
    g.box(x, y, z, 12, 0.04, 12, 0x3b3f46, { surf: SURFACES.plain });
    const n = 20;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      g.box(x + Math.sin(a) * 4.4, y + 0.03, z + Math.cos(a) * 4.4, 0.45, 0.04, 1.5, 0xf2b84a, { surf: SURFACES.plain }, a);
    }
    g.box(x - 1.2, y + 0.03, z, 0.55, 0.04, 3.8, 0xf6f2e8, { surf: SURFACES.plain });
    g.box(x + 1.2, y + 0.03, z, 0.55, 0.04, 3.8, 0xf6f2e8, { surf: SURFACES.plain });
    g.box(x, y + 0.03, z, 1.85, 0.04, 0.55, 0xf6f2e8, { surf: SURFACES.plain });
    const zc = (SHIP.z0 + SHIP.z1) / 2;
    for (const wz of [zc - 2.6, zc + 2.6]) this.solid(345.5, f + 0.5, wz, 1.6, 1.0, 1.6, 0x2f4a3a, SURFACES.metal);
    for (const bz of [SHIP.z0 + 1.4, SHIP.z1 - 1.4]) this.g.at(331, bz).cylinder(331, f + 0.35, bz, 0.3, 0.7, 10, DARK);
    // the foremast, with a white light on top
    const mx = SHIP.tip - 2.7;
    this.g.at(mx, zc).cylinder(mx, f + 3.5, zc, 0.18, 7, 8, STEEL);
    this.box(mx, f + 5.5, zc, 0.12, 0.12, 2.4, STEEL, { surf: SURFACES.steel });
    this.box(mx, f + 7.15, zc, 0.3, 0.3, 0.3, 0xfff6e0, { surf: SURFACES.lamp, glow: -0.95 });
  }

  // ---- moorings and names ----------------------------------------------------------

  /** Ropes to bollards on the quay, and fenders between. */
  private moorings(): void {
    const d = SHIP.deck;
    const z0 = SHIP.z0;
    const q = this.quayY;
    for (const [sx, qx] of [
      [209, 204],
      [214, 240],
      [300, 270],
      [322, 286],
    ] as const) {
      this.line(new Vector3(sx, d + 1.1, z0 + 0.2), new Vector3(qx, q + 0.6, 64.6), 0.16, ROPE);
      this.g.at(qx, 64.6).cylinder(qx, q + 0.35, 64.6, 0.32, 0.7, 10, DARK, 'y', DARK);
    }
    for (const x of [222, 248, 276, 304]) this.g.at(x, z0 - 0.5).cylinder(x, 1.6, z0 - 0.5, 0.6, 2.2, 10, DARK, 'y');
  }

  /** BIG BISCUIT on both sides of the bow, and on the stern over its port of registry. */
  private nameBoards(atlas: SignAtlas): void {
    const [name, port] = atlas.ship;
    if (!name || !port) return;
    for (const [z, fz] of [
      [SHIP.z0 - 0.05, -1],
      [SHIP.z1 + 0.05, 1],
    ] as const)
      this.names.add(new Vector3(318, 4.4, z), 0, fz, 2.4 * name.aspect, 2.4, name);
    this.names.add(new Vector3(SHIP.stern - 0.05, 4.7, 89.5), -1, 0, 1.9 * name.aspect, 1.9, name);
    this.names.add(new Vector3(SHIP.stern - 0.05, 2.6, 89.5), -1, 0, 1.3 * port.aspect, 1.3, port);
  }
}
