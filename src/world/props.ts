// Things to smash: litter bins, sandwich boards, benches, cones, crates,
// barrels, the beach's parasols, deckchairs and balls, and the farm's round
// bales are loose physics bodies that sleep until something hits them;
// street lamps snap off and topple when a car hits them hard. Each kind is
// one instanced mesh. Knocked-about props far from Smal quietly tidy
// themselves back into place.

import type RAPIER from '@dimforge/rapier3d-compat';
import { BufferGeometry, Group, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3 } from 'three';
import { PALETTE } from '../config/palette';
import { GROUPS, RAPIER as R, type Physics } from '../core/physics';
import { Rng } from '../core/rng';
import type { ShopSpot } from './buildings';
import { GeoBuilder, SURFACES } from './geo';
import type { Landmarks } from './landmarks';
import { HARBOUR_BRIDGE_QUAY, HELIPAD, SEED, ZONES } from './layout';
import { worldMaterial } from './materials';
import type { Walkway } from './roads';

export type PropKind = 'bin' | 'board' | 'bench' | 'cone' | 'crate' | 'barrel' | 'bale' | 'deckchair' | 'ball' | 'parasol';

interface KindDef {
  geo: () => BufferGeometry;
  collider: () => RAPIER.ColliderDesc;
  mass: number;
  /** Height of the body centre above the ground. */
  lift: number;
  /** Bounce (default 0.2), and continuous collision for small fast things. */
  restitution?: number;
  ccd?: boolean;
}

const DEFS: Record<PropKind, KindDef> = {
  bin: {
    geo: () => {
      const g = new GeoBuilder();
      g.cylinder(0, 0, 0, 0.27, 0.86, 8, 0x2f5a44, 'y', 0x2f5a44, 0.3, 0, SURFACES.metal);
      g.cylinder(0, 0.46, 0, 0.31, 0.08, 8, 0x24262e, 'y', 0x24262e, 0.31, 0, SURFACES.metal);
      g.box(0, 0.2, 0.29, 0.22, 0.12, 0.02, 0xd9c27a);
      return g.build();
    },
    collider: () => R.ColliderDesc.cylinder(0.45, 0.29),
    mass: 22,
    lift: 0.45,
  },
  board: {
    geo: () => {
      const g = new GeoBuilder();
      g.box(0, 0, 0.12, 0.62, 0.9, 0.04, 0x2b2f3a, { bevel: 0.01 }, 0);
      g.box(0, 0.04, 0.145, 0.5, 0.62, 0.01, 0xf6e7c8);
      g.box(0, 0, -0.12, 0.62, 0.9, 0.04, 0x2b2f3a, { bevel: 0.01 });
      g.box(0, 0.04, -0.145, 0.5, 0.62, 0.01, 0xf6e7c8);
      return g.build();
    },
    collider: () => R.ColliderDesc.cuboid(0.31, 0.45, 0.16),
    mass: 7,
    lift: 0.45,
  },
  bench: {
    geo: () => {
      const g = new GeoBuilder();
      for (const z of [-0.12, 0.0, 0.12]) g.box(0, 0.02, z, 1.8, 0.05, 0.1, 0xa8743e, {}, 0);
      for (const y of [0.3, 0.44]) g.box(0, y, -0.24, 1.8, 0.1, 0.04, 0xa8743e);
      for (const x of [-0.75, 0.75]) {
        g.box(x, -0.22, 0, 0.06, 0.46, 0.4, PALETTE.ink, { surf: SURFACES.metal });
        g.box(x, 0.24, -0.24, 0.06, 0.5, 0.05, PALETTE.ink, { surf: SURFACES.metal });
      }
      return g.build();
    },
    collider: () => R.ColliderDesc.cuboid(0.9, 0.35, 0.28).setTranslation(0, 0.05, -0.03),
    mass: 45,
    lift: 0.45,
  },
  cone: {
    geo: () => {
      const g = new GeoBuilder();
      g.box(0, -0.33, 0, 0.42, 0.04, 0.42, 0xe8642a);
      g.cylinder(0, 0, 0, 0.18, 0.62, 10, 0xf2742e, 'y', 0xf2742e, 0.04);
      g.cylinder(0, 0.04, 0, 0.125, 0.12, 10, 0xf4f4ee, 'y', 0xf4f4ee, 0.105);
      return g.build();
    },
    collider: () => R.ColliderDesc.cone(0.35, 0.2),
    mass: 3,
    lift: 0.35,
  },
  crate: {
    geo: () => {
      const g = new GeoBuilder();
      g.box(0, 0, 0, 0.9, 0.9, 0.9, 0xb08048, { bevel: 0.03 });
      for (const s of [-1, 1]) {
        g.box(0.46 * s, 0, 0, 0.02, 0.86, 0.12, 0x7a5430, {}, 0);
        g.box(0, 0, 0.46 * s, 0.12, 0.86, 0.02, 0x7a5430);
      }
      return g.build();
    },
    collider: () => R.ColliderDesc.cuboid(0.45, 0.45, 0.45),
    mass: 28,
    lift: 0.45,
  },
  barrel: {
    geo: () => {
      const g = new GeoBuilder();
      g.cylinder(0, 0, 0, 0.34, 0.98, 10, 0x2f6db5, 'y', 0x24262e, 0.34, 0, SURFACES.metal);
      for (const y of [-0.3, 0.3]) g.cylinder(0, y, 0, 0.355, 0.05, 10, 0x24262e, 'y', 0x24262e, 0.355, 0, SURFACES.metal);
      return g.build();
    },
    collider: () => R.ColliderDesc.cylinder(0.49, 0.34),
    mass: 38,
    lift: 0.49,
  },
  bale: {
    // a round bale of hay lying on its side (the farm's meadow): it rolls
    geo: () => {
      const g = new GeoBuilder();
      g.cylinder(0, 0, 0, 0.75, 1.2, 12, 0xd8b85e, 'x', 0xe6ca78, 0.75, 0, SURFACES.fabric);
      for (const x of [-0.3, 0.3]) g.cylinder(x, 0, 0, 0.765, 0.05, 12, 0xc8a850, 'x', 0xc8a850, 0.765, 0, SURFACES.fabric);
      return g.build();
    },
    collider: () => R.ColliderDesc.cylinder(0.6, 0.75).setRotation({ x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }),
    mass: 180,
    lift: 0.75,
  },
  deckchair: {
    // a striped deckchair on the beach, leaning back
    geo: () => {
      const g = new GeoBuilder();
      for (const x of [-0.3, 0.3]) {
        g.beam(new Vector3(x, -0.3, 0.35), new Vector3(x, 0.32, -0.35), 0.04, 0.04, 0xb08a58, { surf: SURFACES.wood });
        g.beam(new Vector3(x, -0.3, -0.2), new Vector3(x, 0.05, 0.3), 0.04, 0.04, 0xb08a58, { surf: SURFACES.wood });
      }
      const stripes = [0xd8412f, 0xf6f2ea, 0x5b8fd8, 0xf6f2ea, 0xd8412f];
      stripes.forEach((c, k) => {
        const x = -0.26 + k * 0.13;
        g.beam(new Vector3(x, 0.3, -0.33), new Vector3(x, -0.12, 0.25), 0.13, 0.02, c, { surf: SURFACES.fabric });
      });
      return g.build();
    },
    collider: () => R.ColliderDesc.cuboid(0.32, 0.3, 0.38),
    mass: 7,
    lift: 0.3,
  },
  parasol: {
    // a beach parasol: a pole and a canopy of red and white panels
    geo: () => {
      const g = new GeoBuilder();
      g.cylinder(0, 0, 0, 0.035, 2.4, 5, 0xf2f0ea, 'y', 0xf2f0ea, 0.035, 0, SURFACES.metal);
      const segs = 8;
      const r = 1.3;
      const apex = new Vector3(0, 1.55, 0);
      for (let k = 0; k < segs; k++) {
        const a0 = (k / segs) * Math.PI * 2;
        const a1 = ((k + 1) / segs) * Math.PI * 2;
        const p0 = new Vector3(Math.sin(a0) * r, 1.15, Math.cos(a0) * r);
        const p1 = new Vector3(Math.sin(a1) * r, 1.15, Math.cos(a1) * r);
        const c = k % 2 ? 0xf6f2ea : [0xd8412f, 0x5fb8a5, 0xf2932e, 0x5b8fd8][Math.floor(k / 2)]!;
        g.tri(apex, p1, p0, c, 0, undefined, undefined, SURFACES.fabric);
        g.tri(apex, p0, p1, c, 0, undefined, undefined, SURFACES.fabric);
      }
      return g.build();
    },
    collider: () => R.ColliderDesc.cylinder(1.2, 0.12),
    mass: 4,
    lift: 1.2,
  },
  ball: {
    // a beach ball: light and bouncy, with coloured panels
    geo: () => {
      const g = new GeoBuilder();
      const cols = [0xd8412f, 0xf6f2ea, 0x5b8fd8, 0xf4d030, 0xf6f2ea, 0x5fb8a5];
      const r = 0.35;
      const segs = 6;
      const rings = 5;
      const pt = (i: number, j: number) => {
        const a = (i / segs) * Math.PI * 2;
        const b = (j / rings) * Math.PI;
        return new Vector3(Math.sin(b) * Math.sin(a) * r, Math.cos(b) * r, Math.sin(b) * Math.cos(a) * r);
      };
      for (let i = 0; i < segs; i++) {
        for (let j = 0; j < rings; j++) {
          const c = cols[i]!;
          const a = pt(i, j);
          const b = pt(i + 1, j);
          const cc = pt(i + 1, j + 1);
          const d = pt(i, j + 1);
          if (j > 0) g.tri(a, cc, b, c, 0, undefined, undefined, SURFACES.gloss);
          if (j < rings - 1) g.tri(a, d, cc, c, 0, undefined, undefined, SURFACES.gloss);
        }
      }
      return g.build();
    },
    collider: () => R.ColliderDesc.ball(0.35),
    mass: 1.2,
    lift: 0.35,
    restitution: 0.75,
    ccd: true,
  },
};

interface Prop {
  kind: PropKind;
  body: RAPIER.RigidBody;
  mesh: InstancedMesh;
  index: number;
  home: Vector3;
  homeYaw: number;
  hit: boolean;
  awake: boolean;
}

interface Fallen {
  body: RAPIER.RigidBody;
  mesh: Mesh;
  t: number;
}

const _m = new Matrix4();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3(1, 1, 1);
const _y = new Vector3(0, 1, 0);
const _zero = new Matrix4().makeScale(0, 0, 0);

export class Smashables {
  readonly root = new Group();
  private props: Prop[] = [];
  private byBody = new Map<number, Prop>();
  private lampByCollider = new Map<number, number>();
  private broken = new Set<number>();
  private fallen: Fallen[] = [];
  private tidyTimer = 0;
  /** Called when something is knocked flying or a lamp breaks. */
  onSmash: (kind: PropKind | 'lamp', x: number, y: number, z: number, byPlayer: boolean) => void = () => {};

  constructor(
    private physics: Physics,
    walkways: readonly Walkway[],
    shops: readonly ShopSpot[],
    private landmarks: Landmarks,
    /** More loose things from elsewhere (the farm's round bales), placed after the town's. */
    extra: readonly { kind: PropKind; x: number; z: number; yaw: number }[] = [],
  ) {
    const rng = new Rng(SEED + 77);
    const spots: { kind: PropKind; x: number; z: number; yaw: number; y?: number }[] = [];
    for (const w of walkways) {
      const n = w.pts.length;
      if (n < 8) continue;
      const kerb = w.width / 2 - 0.45;
      const front = w.district === 'front';
      for (let i = 3 + rng.int(0, 6); i < n - 3; i += 14 + rng.int(0, 8)) {
        const q = w.pts[i]!;
        const facing = Math.atan2(-q.ox, -q.oz);
        if (front && rng.next() < 0.45) {
          // benches face the road from the back of the pavement
          spots.push({ kind: 'bench', x: q.x + q.ox * (w.width / 2 - 0.45), z: q.z + q.oz * (w.width / 2 - 0.45), yaw: facing, y: q.y });
        } else {
          spots.push({ kind: 'bin', x: q.x - q.ox * kerb, z: q.z - q.oz * kerb, yaw: rng.next() * 6.28, y: q.y });
        }
      }
    }
    for (const s of shops) {
      if (rng.next() > 0.45) continue;
      const side = rng.next() < 0.5 ? -1 : 1;
      const fx = Math.sin(s.yaw);
      const fz = Math.cos(s.yaw);
      spots.push({ kind: 'board', x: s.x + fx * 1.5 + fz * side * 1.4, z: s.z + fz * 1.5 - fx * side * 1.4, yaw: s.yaw + Math.PI / 2 });
    }
    // the docks: cones round the drift yard, crates and barrels on the quay
    for (const z of ZONES) {
      if (z.name === 'Drift Yard') {
        for (let x = z.x0 + 6; x < z.x1 - 4; x += 7) {
          spots.push({ kind: 'cone', x, z: z.z0 + 3, yaw: 0 });
          spots.push({ kind: 'cone', x, z: z.z1 - 3, yaw: 0 });
        }
        // a slalom down the middle
        for (let zz = z.z0 + 14; zz < z.z1 - 14; zz += 9) spots.push({ kind: 'cone', x: (z.x0 + z.x1) / 2 + ((zz / 9) % 2 ? 3 : -3), z: zz, yaw: 0 });
      }
      if (z.name === 'Quay') {
        for (let zz = z.z0 + 8; zz < z.z1 - 8; zz += 11 + rng.int(0, 8)) {
          const x = z.x1 - 3 - rng.next() * 3;
          const kind: PropKind = rng.next() < 0.55 ? 'crate' : 'barrel';
          const yaw = rng.next() * 6.28;
          const two = rng.next() < 0.5;
          // nothing on the helipad, or on the Harbour Bridge's way over the quay
          if (Math.hypot(x - HELIPAD.x, zz - HELIPAD.z) < HELIPAD.clear) continue;
          if (Math.abs(zz - HARBOUR_BRIDGE_QUAY.z) < HARBOUR_BRIDGE_QUAY.clear) continue;
          spots.push({ kind, x, z: zz, yaw });
          if (two) spots.push({ kind, x: x - 1.1, z: zz + 0.3, yaw: rng.next() * 6.28 });
        }
      }
    }

    // the beach's deckchairs and balls, then anything from elsewhere (after the town's, so those stay put)
    spots.push(...landmarks.beachProps, ...extra);
    const counts = new Map<PropKind, number>();
    for (const s of spots) counts.set(s.kind, (counts.get(s.kind) ?? 0) + 1);
    const meshes = new Map<PropKind, InstancedMesh>();
    for (const [kind, n] of counts) {
      const m = new InstancedMesh(DEFS[kind].geo(), worldMaterial(), n);
      m.name = `props: ${kind}`;
      m.castShadow = true;
      m.receiveShadow = true;
      // instances move about: culled by a padded sphere once they are placed (below)
      m.frustumCulled = false;
      meshes.set(kind, m);
      this.root.add(m);
    }
    const used = new Map<PropKind, number>();
    for (const s of spots) {
      const def = DEFS[s.kind];
      const ground = s.y ?? physics.groundHeight(s.x, s.z, 80);
      if (ground === null) continue;
      const y = ground + def.lift + 0.02;
      _q.setFromAxisAngle(_y, s.yaw);
      const body = physics.world.createRigidBody(
        R.RigidBodyDesc.dynamic()
          .setTranslation(s.x, y, s.z)
          .setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w })
          .setLinearDamping(0.15)
          .setAngularDamping(0.4)
          .setCanSleep(true)
          .setSleeping(true)
          .setCcdEnabled(def.ccd ?? false),
      );
      physics.world.createCollider(def.collider().setMass(def.mass).setFriction(0.7).setRestitution(def.restitution ?? 0.2).setCollisionGroups(GROUPS.prop), body);
      const mesh = meshes.get(s.kind)!;
      const index = used.get(s.kind) ?? 0;
      used.set(s.kind, index + 1);
      const prop: Prop = { kind: s.kind, body, mesh, index, home: new Vector3(s.x, y, s.z), homeYaw: s.yaw, hit: false, awake: true };
      this.props.push(prop);
      this.byBody.set(body.handle, prop);
    }
    landmarks.streetLamps.forEach((l, i) => this.lampByCollider.set(l.collider.handle, i));
    this.syncAll();
    // each kind is culled as one: round where its props stand, with room for
    // the ones knocked about (they tidy home before they get far)
    for (const [kind, m] of meshes) {
      m.count = used.get(kind) ?? 0;
      m.computeBoundingSphere();
      if (!m.boundingSphere) continue;
      this.kindMeshes.push({ m, r: m.boundingSphere.radius });
      m.boundingSphere.radius += 160;
      m.frustumCulled = true;
    }
  }

  /** Each kind's mesh, with the radius round its props' homes before padding. */
  private kindMeshes: { m: InstancedMesh; r: number }[] = [];
  /** Kinds with a prop knocked away from home (not yet tidied back). */
  private loose = new Set<InstancedMesh>();
  /** Fog's far distance: a kind wholly past it, all at home, is not drawn. */
  private viewDistance = Infinity;
  setViewDistance(d: number): void {
    this.viewDistance = d;
  }

  /** Small casters only on High; fallen lamps follow the same rule. */
  private shadows = true;

  setShadows(on: boolean): void {
    this.shadows = on;
    for (const m of this.root.children) m.castShadow = on;
  }

  get count(): number {
    return this.props.length;
  }

  private syncAll(): void {
    for (const p of this.props) {
      this.sync(p);
      p.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  private sync(p: Prop): void {
    const t = p.body.translation();
    const r = p.body.rotation();
    _p.set(t.x, t.y, t.z);
    _q.set(r.x, r.y, r.z, r.w);
    p.mesh.setMatrixAt(p.index, _m.compose(_p, _q, _s));
  }

  /** A prop body by its handle (for bullets). */
  propForBody(handle: number): boolean {
    return this.byBody.has(handle);
  }

  /**
   * Vehicle contact with a collider. `vel` is the car's velocity going into
   * the step (the crash has already taken it away by now). Lamps hit hard
   * enough snap; returns true so the car can carry on through.
   */
  contact(collider: number, vel: Vector3, byPlayer: boolean): boolean {
    const i = this.lampByCollider.get(collider);
    if (i === undefined || this.broken.has(i) || vel.length() < 6.5) return false;
    this.breakLamp(i, vel, byPlayer);
    return true;
  }

  private breakLamp(i: number, vel: Vector3, byPlayer: boolean): void {
    const lm = this.landmarks;
    const l = lm.streetLamps[i]!;
    this.broken.add(i);
    this.lampByCollider.delete(l.collider.handle);
    this.physics.world.removeCollider(l.collider, true);
    lm.lampMesh?.setMatrixAt(i, _zero);
    if (lm.lampMesh) lm.lampMesh.instanceMatrix.needsUpdate = true;
    lm.poolMesh?.setMatrixAt(l.pool, _zero);
    if (lm.poolMesh) lm.poolMesh.instanceMatrix.needsUpdate = true;
    // the lamp post itself goes over
    if (lm.lampMesh) {
      if (this.fallen.length >= 8) this.dropFallen(this.fallen[0]!);
      _q.setFromAxisAngle(_y, l.yaw);
      const body = this.physics.world.createRigidBody(
        R.RigidBodyDesc.dynamic()
          .setTranslation(l.base.x, l.base.y + 0.05, l.base.z)
          .setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w })
          .setLinvel(vel.x * 0.35, 1.2, vel.z * 0.35)
          .setAngularDamping(0.3),
      );
      this.physics.world.createCollider(
        R.ColliderDesc.cuboid(0.14, 3.1, 0.14).setTranslation(0, 3.1, 0).setMass(140).setFriction(0.8).setCollisionGroups(GROUPS.debris),
        body,
      );
      // topple away from the car
      const sp = Math.hypot(vel.x, vel.z) || 1;
      body.setAngvel({ x: (vel.z / sp) * 1.6, y: 0, z: (-vel.x / sp) * 1.6 }, true);
      const mesh = new Mesh(lm.lampMesh.geometry, lm.lampMesh.material);
      mesh.castShadow = this.shadows;
      this.root.add(mesh);
      this.fallen.push({ body, mesh, t: 0 });
    }
    this.onSmash('lamp', l.base.x, l.base.y + 1, l.base.z, byPlayer);
  }

  private dropFallen(f: Fallen): void {
    this.physics.world.removeRigidBody(f.body);
    f.mesh.removeFromParent();
    this.fallen.splice(this.fallen.indexOf(f), 1);
  }

  /**
   * Stand every knocked prop within `r` of (x, z) back up (a smash challenge
   * starting), except any whose home is within 4 m of `clear` (where she is).
   */
  restore(x: number, z: number, r: number, clear?: { x: number; z: number }): number {
    let n = 0;
    for (const p of this.props) {
      if (!p.hit || Math.hypot(p.home.x - x, p.home.z - z) > r) continue;
      if (clear && Math.hypot(p.home.x - clear.x, p.home.z - clear.z) < 4) continue;
      _q.setFromAxisAngle(_y, p.homeYaw);
      p.body.setTranslation(p.home, false);
      p.body.setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }, false);
      p.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
      p.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
      p.body.sleep();
      p.hit = false;
      p.awake = false;
      this.sync(p);
      p.mesh.instanceMatrix.needsUpdate = true;
      n++;
    }
    return n;
  }

  update(dt: number, fx: number, fz: number, playerNear: (x: number, z: number) => boolean): void {
    const touched = new Set<InstancedMesh>();
    for (const p of this.props) {
      const sleeping = p.body.isSleeping();
      if (sleeping && !p.awake) continue;
      p.awake = !sleeping;
      this.sync(p);
      touched.add(p.mesh);
      if (!p.hit) {
        const lv = p.body.linvel();
        if (lv.x * lv.x + lv.y * lv.y + lv.z * lv.z > 6) {
          p.hit = true;
          this.loose.add(p.mesh);
          const t = p.body.translation();
          this.onSmash(p.kind, t.x, t.y, t.z, playerNear(t.x, t.z));
        }
      }
    }
    for (const m of touched) m.instanceMatrix.needsUpdate = true;
    // the camera reaches 300 m past the fog, so frustum culling alone draws
    // the farm's bales from the town; a kind whose props are all at home in the fog is skipped
    for (const { m, r } of this.kindMeshes) {
      const b = m.boundingSphere!;
      m.visible = this.loose.has(m) || Math.hypot(b.center.x - fx, b.center.z - fz) - r < this.viewDistance + 20;
    }
    for (let i = this.fallen.length - 1; i >= 0; i--) {
      const f = this.fallen[i]!;
      f.t += dt;
      const t = f.body.translation();
      const r = f.body.rotation();
      f.mesh.position.set(t.x, t.y, t.z);
      f.mesh.quaternion.set(r.x, r.y, r.z, r.w);
      if (f.t > 40 && Math.hypot(t.x - fx, t.z - fz) > 80) this.dropFallen(f);
    }
    // tidy up out of the way
    this.tidyTimer -= dt;
    if (this.tidyTimer <= 0) {
      this.tidyTimer = 2;
      this.loose.clear();
      for (const p of this.props) if (p.hit) this.loose.add(p.mesh);
      for (const p of this.props) {
        if (!p.hit || !p.body.isSleeping()) continue;
        if (Math.hypot(p.home.x - fx, p.home.z - fz) < 140) continue;
        const t = p.body.translation();
        if (Math.hypot(t.x - fx, t.z - fz) < 140) continue;
        _q.setFromAxisAngle(_y, p.homeYaw);
        p.body.setTranslation(p.home, false);
        p.body.setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }, false);
        p.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
        p.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
        p.body.sleep();
        p.hit = false;
        this.sync(p);
        p.mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }
}
