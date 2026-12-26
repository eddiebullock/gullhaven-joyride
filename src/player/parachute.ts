// Smal's parachute: a ram-air canopy in her colours (marmalade and cream cells,
// sea-glass tips) on a fan of lines down to her raised hands. It rides on the
// hero's root, so it faces where she faces; it opens with a little overshoot,
// banks into turns, and crumples away behind her when she lands.

import { BufferAttribute, BufferGeometry, Group, LineBasicMaterial, LineSegments, Mesh, Vector3 } from 'three';
import { PALETTE } from '../config/palette';
import { GeoBuilder } from '../world/geo';
import { worldMaterial } from '../world/materials';

/** Shoulder height above her feet, the point the canopy banks about. */
const PIVOT = 1.45;
/** Radius of the canopy's arc, from that pivot. */
const ARC = 4.1;
const CELLS = 9;
const SPAN = 1.0; // half the arc, radians
/** Chord stations, front to back, and how far each bulges above the arc. */
const CHORD: [number, number][] = [
  [1.15, 0.0],
  [0.65, 0.2],
  [-0.2, 0.17],
  [-1.25, 0.0],
];

function point(a: number, z: number, bulge: number, out: Vector3): Vector3 {
  const r = ARC + bulge;
  return out.set(Math.sin(a) * r, Math.cos(a) * r, z);
}

function canopyGeometry(): BufferGeometry {
  const b = new GeoBuilder();
  const p = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  for (let i = 0; i < CELLS; i++) {
    const a0 = -SPAN + (2 * SPAN * i) / CELLS;
    const a1 = -SPAN + (2 * SPAN * (i + 1)) / CELLS;
    const tip = i === 0 || i === CELLS - 1;
    const top = tip ? PALETTE.seaGlass : i % 2 === 0 ? PALETTE.marmalade : 0xf6f1e8;
    const under = tip ? 0x3f8d7e : i % 2 === 0 ? 0xc46f1c : 0xd9cfbe;
    for (let j = 0; j < CHORD.length - 1; j++) {
      const [z0, b0] = CHORD[j];
      const [z1, b1] = CHORD[j + 1];
      point(a0, z0, b0, p[0]);
      point(a1, z0, b0, p[1]);
      point(a1, z1, b1, p[2]);
      point(a0, z1, b1, p[3]);
      // seen from above and from below
      b.quad(p[0], p[1], p[2], p[3], top);
      b.quad(p[3], p[2], p[1], p[0], under);
    }
  }
  return b.build();
}

function linesGeometry(): BufferGeometry {
  const pts: number[] = [];
  // her hands, raised beside her head, in the pivot's frame
  const hand = (side: number): [number, number, number] => [side * 0.3, 0.55, 0.05];
  const v = new Vector3();
  for (let i = 0; i <= CELLS; i += 1) {
    const a = -SPAN + (2 * SPAN * i) / CELLS;
    const h = hand(a < 0 ? -1 : 1);
    for (const [z, bulge] of [CHORD[0], CHORD[CHORD.length - 1]]) {
      point(a, z, bulge, v);
      pts.push(v.x, v.y, v.z, ...h);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pts), 3));
  return g;
}

export class Parachute {
  readonly root = new Group();
  private pivot = new Group();
  private canopy: Mesh;
  private lines: LineSegments;
  /** 0 packed, 1 fully open. */
  private openness = 0;
  private open = false;
  private closing = 0;
  private lastFacing = 0;
  private bank = 0;

  constructor() {
    this.canopy = new Mesh(canopyGeometry(), worldMaterial());
    this.canopy.castShadow = true;
    this.lines = new LineSegments(linesGeometry(), new LineBasicMaterial({ color: 0x2a2d33, transparent: true, opacity: 0.7 }));
    this.pivot.position.y = PIVOT;
    this.pivot.add(this.canopy, this.lines);
    this.root.add(this.pivot);
    this.root.visible = false;
  }

  /** Call every frame with whether the canopy is open and which way she faces. */
  update(dt: number, open: boolean, facing: number, flaring: boolean): void {
    if (open && !this.open) {
      this.openness = 0;
      this.closing = 0;
      this.lastFacing = facing;
      this.bank = 0;
    }
    if (!open && this.open) this.closing = 1e-6;
    this.open = open;
    if (open) {
      this.openness = Math.min(1, this.openness + dt / 0.55);
      const t = this.openness;
      // ease out with a small overshoot, as the cells fill
      const s = 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2;
      const spread = Math.max(0.15, s);
      this.pivot.scale.set(spread, Math.max(0.3, s), 0.6 + 0.4 * spread);
      this.pivot.position.set(0, PIVOT, 0);
      let yawRate = facing - this.lastFacing;
      yawRate = Math.atan2(Math.sin(yawRate), Math.cos(yawRate)) / Math.max(dt, 1e-3);
      this.lastFacing = facing;
      const target = Math.max(-0.4, Math.min(0.4, -yawRate * 0.32));
      this.bank += (target - this.bank) * (1 - Math.exp(-dt * 4));
      this.pivot.rotation.set(flaring ? -0.12 : 0.05, 0, this.bank);
      this.root.visible = true;
      return;
    }
    if (this.closing > 0) {
      // crumple down behind her
      this.closing += dt / 0.5;
      const k = Math.min(1, this.closing);
      this.pivot.scale.set(1 - 0.5 * k, Math.max(0.02, 1 - k), 1 - 0.3 * k);
      this.pivot.position.set(0, PIVOT - 1.3 * k, -2.2 * k);
      this.pivot.rotation.set(-0.9 * k, 0, this.bank * (1 - k));
      if (k >= 1) {
        this.closing = 0;
        this.root.visible = false;
      }
      return;
    }
    this.root.visible = false;
  }
}
