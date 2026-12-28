// Buildings: lots laid along every street side, then the block interiors
// filled in. Each district has its own style. All buildings merge into a
// handful of meshes (one per tile) and get box or roof-shaped colliders.

import { Group, Vector3 } from 'three';
import { PALETTE } from '../config/palette';
import { GROUPS, RAPIER, type Physics } from '../core/physics';
import { Rng } from '../core/rng';
import { ChunkBuilder, GeoBuilder, SURFACES, type Surface } from './geo';
import { districtAt, MAP, SEED, ZONES, type DistrictId } from './layout';
import { worldMaterial } from './materials';
import type { RoadNetwork } from './roads';
import { SignBuilder, type SignAtlas } from './signs';
import type { Terrain } from './terrain';

const STOREY = 3.1;
const KERB_H = 0.12;
/** The old map's north edge: blocks are filled from here south. */
const TOWN_NORTH = -300;
/** Where the north ridge starts to climb. */
const RIDGE_FOOT = -226;
/** Taken plots, one cell a metre over the whole heightfield. */
const OCC_W = MAP.grid.maxX - MAP.grid.minX;
const OCC_D = MAP.grid.maxZ - MAP.grid.minZ;
const occIndex = (x: number, z: number): number => {
  const ix = Math.floor(x - MAP.grid.minX);
  const iz = Math.floor(z - MAP.grid.minZ);
  return ix >= 0 && iz >= 0 && ix < OCC_W && iz < OCC_D ? iz * OCC_W + ix : -1;
};

export interface Lot {
  x: number;
  z: number;
  yaw: number;
  w: number;
  d: number;
  /** Ground floor level. */
  y0: number;
  /** Lowest ground under the footprint. */
  yb: number;
  district: DistrictId;
  /** Faces a street (gets a proper front). */
  street: boolean;
  floors: number;
  height: number;
}

export interface ShopSpot {
  x: number;
  y: number;
  z: number;
  /** Facing out of the shop, toward the street. */
  yaw: number;
  name: string;
}

interface Face {
  nx: number;
  nz: number;
  rx: number;
  rz: number;
  dist: number;
  span: number;
}

function faces(w: number, d: number): { front: Face; back: Face; right: Face; left: Face } {
  return {
    front: { nx: 0, nz: 1, rx: 1, rz: 0, dist: d / 2, span: w },
    back: { nx: 0, nz: -1, rx: -1, rz: 0, dist: d / 2, span: w },
    right: { nx: 1, nz: 0, rx: 0, rz: -1, dist: w / 2, span: d },
    left: { nx: -1, nz: 0, rx: 0, rz: 1, dist: w / 2, span: d },
  };
}

function fp(f: Face, u: number, y: number, e: number): Vector3 {
  return new Vector3(f.nx * (f.dist + e) + f.rx * u, y, f.nz * (f.dist + e) + f.rz * u);
}

function faceQuad(
  g: GeoBuilder,
  f: Face,
  u0: number,
  u1: number,
  y0: number,
  y1: number,
  e: number,
  color: number,
  glow: number,
  surf: Surface,
  unit = true,
): void {
  g.quad(fp(f, u0, y0, e), fp(f, u1, y0, e), fp(f, u1, y1, e), fp(f, u0, y1, e), color, glow, unit, surf);
}

/** Small box stuck to a face (sills, bands, fascias). */
function faceBox(
  g: GeoBuilder,
  f: Face,
  u: number,
  y: number,
  along: number,
  h: number,
  depth: number,
  color: number,
  surf: Surface,
  glow = 0,
): void {
  const c = fp(f, u, y, depth / 2);
  const sx = f.nx !== 0 ? depth : along;
  const sz = f.nx !== 0 ? along : depth;
  g.box(c.x, c.y, c.z, sx, h, sz, color, { surf, glow });
}

const BRICKS = [0xb5654a, 0xa8573f, 0xc47a5a, 0x9a5a48];
const WAREHOUSE = [0x8fa3b5, 0x9a8f7e, 0x7d8b77, 0xb0a28a, 0x6f8fb0, 0xc9b9a0];
const SHUTTER = [0x5a6470, 0x6f7f8f, 0x3e4a58];
const DOORS = [0x1c2b45, 0xd8412f, 0x2e5a4a, 0x5fb8a5, 0xf2b84a, 0x6a2a3e];

export class Buildings {
  readonly root = new Group();
  readonly lots: Lot[] = [];
  readonly shops: ShopSpot[] = [];
  /** Rooftop billboard and sign anchors are built here too. */
  private occ = new Uint8Array(OCC_W * OCC_D);
  private rng = new Rng(SEED ^ 0xb111d);
  private body: RAPIER.RigidBody;

  constructor(
    private physics: Physics,
    private terrain: Terrain,
    private roads: RoadNetwork,
    private signs: SignAtlas,
    private exclude: { x: number; z: number; r: number }[],
  ) {
    this.body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    this.layFrontages(false);
    this.fillBlocks();
    // the Downs from their own dice, so adding to them never moves a house in town
    this.rng = new Rng(SEED ^ 0xd0a5);
    this.layFrontages(true);
    this.build();
  }

  // ---- Placement -------------------------------------------------------------

  /** Lots along the street sides: the town's roads, or (`outskirts`) those out on the Downs. */
  private layFrontages(outskirts: boolean): void {
    const rng = this.rng;
    for (const r of this.roads.roads) {
      if (r.def.kind === 'pier' || r.def.kind === 'yard' || r.def.lots === false) continue;
      if (!!r.def.outskirts !== outskirts) continue;
      const step = r.pts.length > 1 ? r.pts[1]!.s : 2;
      for (const side of [-1, 1]) {
        let s = 8;
        while (s < r.length - 8) {
          const i = Math.min(r.pts.length - 1, Math.round(s / step));
          const p = r.pts[i]!;
          const district = districtAt(p.x, p.z);
          if ((district === 'head' && !rng.chance(0.25)) || (district === 'downs' && !rng.chance(0.1))) {
            s += 10;
            continue;
          }
          const st = STYLE[district];
          const w = rng.range(st.w[0], st.w[1]);
          const d = rng.range(st.d[0], st.d[1]);
          const off = r.half + r.pavement + 0.35 + d / 2 + (district === 'docks' ? 3 : 0);
          // right of travel is u > 0: x = s.x - tz u, z = s.z + tx u
          const cx = p.x - p.tz * off * side;
          const cz = p.z + p.tx * off * side;
          // front faces the road
          const fx = p.tz * side;
          const fz = -p.tx * side;
          const yaw = Math.atan2(fx, fz);
          const y0 = r.pavement > 0 ? p.y + KERB_H : p.y;
          const lot = this.tryLot(cx, cz, yaw, w, d, district, true, y0);
          if (lot) s += w + (st.gap ? rng.range(0, st.gap) : 0);
          else s += 2.5;
        }
      }
    }
  }

  private fillBlocks(): void {
    const rng = this.rng;
    const b = MAP.bounds;
    // from the ridge south: the Downs are open country, with no blocks to fill
    // (and only the old island: Highwater's towers are laid out by world/towers)
    for (let z = TOWN_NORTH; z < MAP.townSouth; z += 9) {
      for (let x = b.minX; x < MAP.townEast; x += 9) {
        const px = x + rng.range(-2, 2);
        const pz = z + rng.range(-2, 2);
        const district = districtAt(px, pz);
        // (and none up on the ridge either side of the Notch)
        if (district === 'head' || district === 'downs' || pz < RIDGE_FOOT) continue;
        const clear = this.roads.lotClearance(px, pz, true);
        if (clear < 5 || clear > 60) continue;
        const pose = this.roads.nearestPose(px, pz, undefined, true);
        if (!pose) continue;
        const st = STYLE[district];
        const w = rng.range(st.w[0], st.w[1]) * (district === 'docks' ? 1 : 1.2);
        const d = rng.range(st.d[0], st.d[1]);
        this.tryLot(px, pz, pose.yaw + Math.PI / 2, w, d, district, false, null);
      }
    }
  }

  private points(x: number, z: number, yaw: number, w: number, d: number, step: number, inset: number): [number, number][] {
    const out: [number, number][] = [];
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const nx = Math.max(1, Math.ceil((w - inset * 2) / step));
    const nz = Math.max(1, Math.ceil((d - inset * 2) / step));
    for (let i = 0; i <= nx; i++) {
      for (let k = 0; k <= nz; k++) {
        const lx = -w / 2 + inset + ((w - inset * 2) * i) / nx;
        const lz = -d / 2 + inset + ((d - inset * 2) * k) / nz;
        out.push([x + lx * c + lz * s, z - lx * s + lz * c]);
      }
    }
    return out;
  }

  private tryLot(
    x: number,
    z: number,
    yaw: number,
    w: number,
    d: number,
    district: DistrictId,
    street: boolean,
    y0: number | null,
  ): Lot | null {
    const b = MAP.bounds;
    const pts = this.points(x, z, yaw, w, d, 2.5, 0);
    let lo = Infinity;
    let hi = -Infinity;
    for (const [px, pz] of pts) {
      if (px < b.minX || px > b.maxX || pz < b.minZ || pz > MAP.townSouth) return null;
      if (this.roads.lotClearance(px, pz, true) < 0.15) return null;
      const cd = this.terrain.coastDistance(px, pz);
      if (cd < 4) return null;
      if (district === 'front' && cd < 42) return null;
      for (const zn of ZONES) {
        if (zn.reserve && px > zn.x0 - 3 && px < zn.x1 + 3 && pz > zn.z0 - 3 && pz < zn.z1 + 3) return null;
      }
      for (const e of this.exclude) if ((px - e.x) ** 2 + (pz - e.z) ** 2 < e.r * e.r) return null;
      if (this.occ[occIndex(px, pz)]) return null;
      const h = this.terrain.heightAt(px, pz);
      if (h < 0.8) return null;
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    if (hi - lo > 7) return null;
    // finer occupancy check on a 1 m grid
    for (const [px, pz] of this.points(x, z, yaw, w, d, 1, 0.3)) {
      if (this.occ[occIndex(px, pz)]) return null;
    }
    for (const [px, pz] of this.points(x, z, yaw, w, d, 0.7, 0)) {
      const i = occIndex(px, pz);
      if (i >= 0) this.occ[i] = 1;
    }
    const st = STYLE[district];
    const rng = this.rng;
    const floors = rng.int(st.floors[0], st.floors[1]) + (street ? 0 : rng.int(-1, 0));
    const f = Math.max(1, floors);
    const floor = y0 ?? lo + 0.15;
    const lot: Lot = {
      x,
      z,
      yaw,
      w,
      d,
      y0: Math.max(floor, lo + 0.05),
      yb: lo - 0.6,
      district,
      street,
      floors: f,
      height: district === 'docks' ? rng.range(7, 12) : f * STOREY + 0.4,
    };
    this.lots.push(lot);
    return lot;
  }

  // ---- Geometry --------------------------------------------------------------

  private build(): void {
    const chunks = new ChunkBuilder(120);
    const signs = new SignBuilder();
    const rng = new Rng(SEED ^ 0x5e1f);
    let shopIndex = 0;
    let neonIndex = 0;
    let billIndex = 0;
    for (const lot of this.lots) {
      const g = chunks.at(lot.x, lot.z);
      g.pushTRS(lot.x, 0, lot.z, lot.yaw);
      let roof: { pts: number[] } | null = null;
      if (lot.district === 'docks') roof = this.warehouse(g, lot, rng);
      else roof = this.house(g, lot, rng, (kind, u, y, w, h, e) => {
        const f = faces(lot.w, lot.d).front;
        const lc = fp(f, u, y, e);
        const world = this.toWorld(lot, lc);
        const fx = Math.sin(lot.yaw);
        const fz = Math.cos(lot.yaw);
        if (kind === 'shop') {
          const neon = lot.district === 'front' || rng.chance(0.3);
          const list = neon ? this.signs.neon : this.signs.shop;
          const cellRef = list[(neon ? neonIndex++ : shopIndex++) % list.length]!;
          const sw = Math.min(w, h * cellRef.aspect);
          signs.add(world, fx, fz, sw, sw / cellRef.aspect, cellRef);
          const door = this.toWorld(lot, fp(f, 0, lot.y0, 1.6));
          this.shops.push({ x: door.x, y: lot.y0, z: door.z, yaw: lot.yaw, name: cellRef.text });
        } else if (this.signs.billboard.length) {
          const cellRef = this.signs.billboard[billIndex++ % this.signs.billboard.length]!;
          signs.add(world, fx, fz, w, w / cellRef.aspect, cellRef);
        }
      });
      g.pop();
      this.collider(lot, roof);
    }
    for (const m of chunks.meshes(worldMaterial())) {
      m.castShadow = true;
      m.receiveShadow = true;
      this.root.add(m);
    }
    const sm = signs.build(this.signs.material);
    if (sm) this.root.add(sm);
  }

  private toWorld(lot: Lot, p: Vector3): Vector3 {
    const c = Math.cos(lot.yaw);
    const s = Math.sin(lot.yaw);
    return new Vector3(lot.x + p.x * c + p.z * s, p.y, lot.z - p.x * s + p.z * c);
  }

  private collider(lot: Lot, roof: { pts: number[] } | null): void {
    const top = lot.y0 + lot.height;
    const hy = (top - lot.yb) / 2;
    const q = { x: 0, y: Math.sin(lot.yaw / 2), z: 0, w: Math.cos(lot.yaw / 2) };
    this.physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(lot.w / 2, hy, lot.d / 2)
        .setTranslation(lot.x, lot.yb + hy, lot.z)
        .setRotation(q)
        .setFriction(0.6)
        .setCollisionGroups(GROUPS.static),
      this.body,
    );
    if (roof) {
      const desc = RAPIER.ColliderDesc.convexHull(new Float32Array(roof.pts));
      if (desc) {
        this.physics.world.createCollider(
          desc.setTranslation(lot.x, 0, lot.z).setRotation(q).setCollisionGroups(GROUPS.static),
          this.body,
        );
      }
    }
  }

  /** Terraces, shops, hotels and cottages. Returns roof hull points (local). */
  private house(
    g: GeoBuilder,
    lot: Lot,
    rng: Rng,
    sign: (kind: 'shop' | 'billboard', u: number, y: number, w: number, h: number, e: number) => void,
  ): { pts: number[] } | null {
    const { w, d, y0, yb, district } = lot;
    const st = STYLE[district];
    const top = y0 + lot.height;
    const F = faces(w, d);
    const brick = district === 'market' && rng.chance(0.4);
    const paint = brick ? rng.pick(BRICKS) : rng.pick(PALETTE.paints);
    const wallSurf = brick ? SURFACES.brick : SURFACES.paint;
    const trim = brick ? PALETTE.cream : rng.chance(0.5) ? 0xffffff : PALETTE.cream;
    // plinth and walls
    g.box(0, (yb + y0 + 0.35) / 2, 0, w + 0.08, y0 + 0.35 - yb, d + 0.08, PALETTE.cliffDark, { surf: SURFACES.stone });
    g.box(0, (y0 + top) / 2, 0, w, top - y0, d, paint, { surf: wallSurf, ao: 0.18, skipBottom: true });

    const bays = Math.max(1, Math.floor(w / st.bay));
    const bw = w / bays;
    const shop = lot.street && rng.chance(st.shops);
    const glowFor = () => (rng.chance(0.7) ? rng.range(0.25, 0.92) : 0);

    // front: ground floor
    const front = F.front;
    const facadeFaces = lot.street ? [front] : [front, F.back];
    if (shop) {
      for (let b = 0; b < bays; b++) {
        const u0 = -w / 2 + b * bw + 0.25;
        const u1 = -w / 2 + (b + 1) * bw - 0.25;
        faceQuad(g, front, u0, u1, y0 + 0.05, y0 + 2.75, 0.03, 0xffffff, rng.range(0.12, 0.22), SURFACES.shopfront);
      }
      // fascia and sign
      const fascia = rng.pick([PALETTE.ink, PALETTE.postbox, PALETTE.seaGlass, 0x2e4a3a, PALETTE.cream]);
      faceBox(g, front, 0, y0 + 3.15, w - 0.2, 0.7, 0.2, fascia, SURFACES.gloss);
      sign('shop', 0, y0 + 3.15, w - 1.2, 0.56, 0.215);
      if (rng.chance(st.awnings)) this.awning(g, front, w, y0 + 2.85, rng);
    } else if (lot.street) {
      for (let b = 0; b < bays; b++) {
        const uc = -w / 2 + (b + 0.5) * bw;
        if (b === Math.floor(bays / 2)) {
          faceQuad(g, front, uc - 0.55, uc + 0.55, y0, y0 + 2.2, 0.03, rng.pick(DOORS), 0, SURFACES.wood, false);
          faceBox(g, front, uc, y0 + 2.35, 1.4, 0.12, 0.25, trim, SURFACES.plain);
        } else this.window(g, front, uc, y0 + 0.9, Math.min(1.5, bw * 0.55), 1.5, trim, glowFor());
      }
    }
    // upper floors
    for (const f of facadeFaces) {
      const floorsFrom = f === front && lot.street ? 1 : 0;
      for (let fl = floorsFrom; fl < lot.floors; fl++) {
        const glow = glowFor();
        for (let b = 0; b < bays; b++) {
          const uc = -w / 2 + (b + 0.5) * bw;
          this.window(g, f, uc, y0 + fl * STOREY + 0.9, Math.min(1.5, bw * 0.55), 1.65, trim, rng.chance(0.8) ? glow : 0);
        }
      }
    }
    // side windows on the back-fill blocks
    if (!lot.street) {
      for (const f of [F.left, F.right]) {
        const sb = Math.max(1, Math.floor(d / 4));
        for (let fl = 0; fl < lot.floors; fl++) {
          for (let b = 0; b < sb; b++) {
            const uc = -d / 2 + (b + 0.5) * (d / sb);
            this.window(g, f, uc, y0 + fl * STOREY + 0.9, 1.2, 1.5, trim, glowFor());
          }
        }
      }
    }
    // string course and cornice
    if (lot.floors > 1) faceBox(g, front, 0, y0 + STOREY - 0.05, w, 0.18, 0.1, trim, SURFACES.plain);

    // bay windows on the seafront
    if (district === 'front' && lot.street && lot.floors >= 3 && rng.chance(0.55)) {
      const bwid = Math.min(2.8, w * 0.45);
      const yA = y0 + STOREY;
      const yB = y0 + STOREY * (lot.floors - 1) + 2.8;
      for (const uc of w > 9 ? [-w / 4, w / 4] : [0]) {
        const c = fp(front, uc, (yA + yB) / 2, 0.35);
        g.box(c.x, c.y, c.z, bwid, yB - yA, 0.7, trim, { surf: SURFACES.paint, topColor: PALETTE.roofSlate });
        for (let fl = 1; fl < lot.floors; fl++) {
          const bf: Face = { ...front, dist: front.dist + 0.7 };
          this.window(g, bf, uc, y0 + fl * STOREY + 0.8, bwid * 0.7, 1.7, trim, glowFor(), false);
        }
      }
    }

    // roof
    let roofPts: number[] | null = null;
    if (st.roof === 'flat' || (st.roof === 'mixed' && rng.chance(0.5))) {
      const pc = trim;
      g.box(0, top + 0.3, d / 2 - 0.12, w, 0.6, 0.24, pc, { surf: SURFACES.plain });
      g.box(0, top + 0.3, -d / 2 + 0.12, w, 0.6, 0.24, pc, { surf: SURFACES.plain });
      g.box(w / 2 - 0.12, top + 0.3, 0, 0.24, 0.6, d - 0.48, pc, { surf: SURFACES.plain });
      g.box(-w / 2 + 0.12, top + 0.3, 0, 0.24, 0.6, d - 0.48, pc, { surf: SURFACES.plain });
      g.box(0, top + 0.02, 0, w - 0.4, 0.04, d - 0.4, 0x8a8478, { surf: SURFACES.concrete, skipBottom: true });
      if (lot.street) faceBox(g, front, 0, top - 0.15, w + 0.2, 0.3, 0.3, trim, SURFACES.plain);
      // rooftop clutter
      const n = rng.int(0, 3);
      for (let i = 0; i < n; i++) {
        const x = rng.range(-w / 2 + 1.2, w / 2 - 1.2);
        const z = rng.range(-d / 2 + 1.2, d / 2 - 1.2);
        if (rng.chance(0.5)) g.box(x, top + 0.45, z, 1.2, 0.9, 0.8, 0xb8b8b0, { surf: SURFACES.metal, bevel: 0.05 });
        else g.cylinder(x, top + 0.9, z, 0.6, 1.8, 10, 0x9aa3a8, 'y', 0x9aa3a8, 0.6, 0, SURFACES.metal);
      }
      if (lot.street && district !== 'steps' && w > 8 && rng.chance(0.12)) {
        // rooftop billboard
        const bwid = Math.min(w - 1, 9);
        const bh = bwid / 4;
        g.box(-bwid / 3, top + 1.2, d / 2 - 1.5, 0.15, 2.4, 0.15, 0x4a4a4a, { surf: SURFACES.steel });
        g.box(bwid / 3, top + 1.2, d / 2 - 1.5, 0.15, 2.4, 0.15, 0x4a4a4a, { surf: SURFACES.steel });
        g.box(0, top + 1.6 + bh / 2, d / 2 - 1.6, bwid + 0.3, bh + 0.3, 0.2, 0x2a2a2a, { surf: SURFACES.steel });
        sign('billboard', 0, top + 1.6 + bh / 2, bwid, bh, -1.49);
      }
    } else {
      const roofH = Math.min(w, d) * rng.range(0.32, 0.45);
      const gableFront = district === 'market' && rng.chance(0.3);
      const roofColor = st.roofColor ?? (rng.chance(0.5) ? PALETTE.roofTerracotta : PALETTE.roofSlate);
      const roofSurf = roofColor === PALETTE.roofTerracotta ? SURFACES.roofTile : SURFACES.slate;
      const over = 0.35;
      if (gableFront) {
        g.gable(0, top, 0, w, roofH, d, roofColor, paint, 0, over, roofSurf, wallSurf);
        roofPts = hullPts(w + over * 2, d + over, roofH, top, false);
      } else {
        g.gable(0, top, 0, d, roofH, w, roofColor, paint, Math.PI / 2, over, roofSurf, wallSurf);
        roofPts = hullPts(w + over, d + over * 2, roofH, top, true);
      }
      // chimneys
      if (rng.chance(0.75)) {
        const cx = gableFront ? 0 : rng.pick([-w / 2 + 0.8, w / 2 - 0.8]);
        const cz = gableFront ? -d / 2 + 0.8 : 0;
        g.box(cx, top + roofH * 0.7, cz, 0.7, roofH * 0.9 + 1, 0.7, brick ? paint : rng.pick(BRICKS), {
          surf: SURFACES.brick,
          topColor: 0x3a3a3a,
        });
        g.cylinder(cx + 0.12, top + roofH * 1.2 + 0.7, cz, 0.12, 0.4, 6, 0xc8674a, 'y', 0x2a2a2a);
      }
    }
    return roofPts ? { pts: roofPts } : null;
  }

  private window(g: GeoBuilder, f: Face, uc: number, y: number, ww: number, wh: number, trim: number, glow: number, sill = true): void {
    faceQuad(g, f, uc - ww / 2, uc + ww / 2, y, y + wh, 0.025, 0xffffff, glow, SURFACES.window);
    if (sill) faceBox(g, f, uc, y - 0.06, ww + 0.24, 0.12, 0.16, trim, SURFACES.plain);
  }

  private awning(g: GeoBuilder, f: Face, w: number, y: number, rng: Rng): void {
    const cols = rng.pick([
      [PALETTE.postbox, PALETTE.cream],
      [PALETTE.seaGlass, PALETTE.cream],
      [PALETTE.marmalade, PALETTE.cream],
      [PALETTE.ink, PALETTE.cream],
      [0x2e5a4a, PALETTE.cream],
    ]);
    const depth = 1.5;
    const n = Math.max(2, Math.round((w - 0.6) / 0.5));
    const sw = (w - 0.6) / n;
    for (let i = 0; i < n; i++) {
      const u0 = -w / 2 + 0.3 + i * sw;
      const u1 = u0 + sw;
      const col = cols[i % 2]!;
      const a = fp(f, u0, y + 0.4, 0.05);
      const b = fp(f, u1, y + 0.4, 0.05);
      const c = fp(f, u1, y, depth);
      const dd = fp(f, u0, y, depth);
      // top and underside
      g.quad(dd, c, b, a, col, 0, false, SURFACES.fabric);
      g.quad(a, b, c, dd, col, 0, false, SURFACES.fabric);
      // valance
      const e = fp(f, u0, y - 0.3, depth);
      const h = fp(f, u1, y - 0.3, depth);
      g.quad(e, h, c, dd, col, 0, false, SURFACES.fabric);
      g.quad(dd, c, h, e, col, 0, false, SURFACES.fabric);
    }
  }

  private warehouse(g: GeoBuilder, lot: Lot, rng: Rng): { pts: number[] } | null {
    const { w, d, y0, yb } = lot;
    const top = y0 + lot.height;
    const F = faces(w, d);
    const col = rng.pick(WAREHOUSE);
    g.box(0, (yb + y0 + 0.3) / 2, 0, w + 0.1, y0 + 0.3 - yb, d + 0.1, PALETTE.concrete, { surf: SURFACES.concrete });
    g.box(0, (y0 + top) / 2, 0, w, top - y0, d, col, { surf: SURFACES.metal, ao: 0.25, skipBottom: true });
    // roller doors
    const n = Math.max(1, Math.floor(w / 9));
    for (let i = 0; i < n; i++) {
      const uc = -w / 2 + (i + 0.5) * (w / n);
      faceQuad(g, F.front, uc - 2.4, uc + 2.4, y0, y0 + 5, 0.03, rng.pick(SHUTTER), 0, SURFACES.metal, false);
      faceBox(g, F.front, uc, y0 + 5.15, 5.2, 0.3, 0.3, 0x3e4a58, SURFACES.steel);
      // lamp over the door
      faceBox(g, F.front, uc, y0 + 5.6, 0.5, 0.18, 0.4, 0xffe3a8, SURFACES.lamp, -0.35);
    }
    // clerestory windows
    for (const f of [F.front, F.back, F.left, F.right]) {
      const k = Math.max(1, Math.floor(f.span / 3.2));
      for (let i = 0; i < k; i++) {
        const uc = -f.span / 2 + (i + 0.5) * (f.span / k);
        faceQuad(g, f, uc - 1, uc + 1, top - 2.1, top - 0.9, 0.03, 0xffffff, rng.chance(0.5) ? 0.4 : 0, SURFACES.window);
      }
    }
    // shallow pitched roof
    const roofH = 1.6;
    g.gable(0, top, 0, d, roofH, w, 0x6f7a84, col, Math.PI / 2, 0.4, SURFACES.metal, SURFACES.metal);
    if (rng.chance(0.4)) {
      const fascia = rng.pick([PALETTE.ink, PALETTE.postbox, PALETTE.seaGlass]);
      faceBox(g, F.front, 0, top - 0.6, Math.min(w - 2, 14), 1.1, 0.15, fascia, SURFACES.gloss);
    }
    return { pts: hullPts(w + 0.4, d + 0.8, roofH, top, true) };
  }
}

/** Six points of a gable roof prism (local), ridge along x when alongX. */
function hullPts(w: number, d: number, h: number, base: number, alongX: boolean): number[] {
  const hw = w / 2;
  const hd = d / 2;
  if (alongX) {
    return [-hw, base, -hd, hw, base, -hd, -hw, base, hd, hw, base, hd, -hw, base + h, 0, hw, base + h, 0];
  }
  return [-hw, base, -hd, hw, base, -hd, -hw, base, hd, hw, base, hd, 0, base + h, -hd, 0, base + h, hd];
}

interface Style {
  w: [number, number];
  d: [number, number];
  floors: [number, number];
  bay: number;
  shops: number;
  awnings: number;
  roof: 'flat' | 'gable' | 'mixed';
  roofColor?: number;
  gap: number;
}

const STYLE: Record<DistrictId, Style> = {
  front: { w: [8, 14], d: [11, 14], floors: [3, 5], bay: 3.2, shops: 0.7, awnings: 0.5, roof: 'mixed', gap: 0 },
  market: { w: [6, 10], d: [9, 12], floors: [2, 3], bay: 3, shops: 0.75, awnings: 0.55, roof: 'gable', gap: 0.4 },
  steps: { w: [5.5, 8], d: [7, 9], floors: [2, 2], bay: 2.8, shops: 0.1, awnings: 0.3, roof: 'gable', roofColor: PALETTE.roofSlate, gap: 1.2 },
  docks: { w: [18, 30], d: [14, 22], floors: [1, 1], bay: 9, shops: 0, awnings: 0, roof: 'gable', gap: 4 },
  head: { w: [6, 8], d: [7, 8], floors: [1, 2], bay: 3, shops: 0, awnings: 0, roof: 'gable', roofColor: PALETTE.roofSlate, gap: 6 },
  downs: { w: [7, 10], d: [7, 9], floors: [1, 2], bay: 3, shops: 0, awnings: 0, roof: 'gable', roofColor: PALETTE.roofTerracotta, gap: 12 },
  // never used for houses (towers.ts and camp.ts build these), but every district needs a style
  city: { w: [10, 16], d: [10, 14], floors: [4, 6], bay: 3.2, shops: 0.8, awnings: 0.3, roof: 'flat', gap: 0 },
  camp: { w: [8, 12], d: [6, 8], floors: [1, 1], bay: 3, shops: 0, awnings: 0, roof: 'flat', gap: 8 },
  zoo: { w: [8, 12], d: [6, 8], floors: [1, 1], bay: 3, shops: 0, awnings: 0, roof: 'gable', gap: 8 },
};
