// One AI driver: follows lanes (cruise), heads for a target through the lane
// graph and then straight at it (pursue), or drives off fast (flee). Brakes
// for cars, people and Smal in its path, backs out when stuck.

import type { Vector3 } from 'three';
import type { Vehicle } from '../vehicles/vehicle';
import type { Lane, LaneGraph } from './lanes';

export type DriveMode = 'cruise' | 'pursue' | 'flee' | 'stop';

/** Things to avoid: positions (x, z) with a radius. */
export interface Obstacle {
  x: number;
  z: number;
  r: number;
  /** A person: honk at them. */
  person?: boolean;
}

export interface DriverWorld {
  vehicles: readonly Vehicle[];
  obstacles: readonly Obstacle[];
}

export class LaneDriver {
  lane: Lane;
  i: number;
  private next: Lane | null = null;
  mode: DriveMode = 'cruise';
  /** Where to go in pursue mode (and what to flee from). */
  target: Vector3 | null = null;
  /** Seconds left of nervous, faster driving. */
  panic = 0;
  /** Seconds it has wanted to move but could not. */
  stuck = 0;
  private reverseT = 0;
  /** Set when something blocks the way; the owner decides whether to honk. */
  blockedByPerson = 0;
  /** Speed multiplier on lane speed (police drive faster). */
  speedScale = 1;

  constructor(
    readonly v: Vehicle,
    readonly graph: LaneGraph,
    lane: Lane,
    i: number,
  ) {
    this.lane = lane;
    this.i = i;
  }

  /** Re-join the nearest lane heading roughly the way the car points. */
  rejoin(): boolean {
    const p = this.v.phys;
    const n = this.graph.nearest(p.pos.x, p.pos.z, Math.atan2(p.fwd.x, p.fwd.z), 80);
    if (!n) return false;
    this.lane = n.lane;
    this.i = n.i;
    this.next = null;
    return true;
  }

  private pickNext(from: Lane): Lane {
    const g = this.graph;
    const opts = from.next;
    if ((this.mode === 'pursue' || this.mode === 'flee') && this.target && opts.length > 1) {
      // greedy: the exit whose far end is nearest (or furthest) from the target
      let best = opts[0]!;
      let bestScore = Infinity;
      for (const id of opts) {
        const l = g.lanes[id]!;
        const e = l.pts[l.pts.length - 1]!;
        let d = Math.hypot(e.x - this.target.x, e.z - this.target.z);
        if (this.mode === 'flee') d = -d;
        d += Math.random() * 15;
        if (d < bestScore) {
          bestScore = d;
          best = id;
        }
      }
      return g.lanes[best]!;
    }
    return g.lanes[opts[Math.floor(Math.random() * opts.length)]!]!;
  }

  /** Point `dist` metres ahead along the lane path from the current index. */
  private ahead(dist: number, out: { x: number; z: number; tx: number; tz: number }): void {
    let lane = this.lane;
    let i = this.i;
    let left = dist;
    for (let guard = 0; guard < 200; guard++) {
      const pts = lane.pts;
      if (i >= pts.length - 1) {
        if (lane === this.lane) {
          if (!this.next) this.next = this.pickNext(lane);
          lane = this.next;
        } else lane = this.graph.lanes[lane.next[0]!]!;
        i = 0;
        continue;
      }
      const a = pts[i]!;
      const b = pts[i + 1]!;
      const seg = Math.hypot(b.x - a.x, b.z - a.z);
      if (seg >= left) {
        const t = left / Math.max(seg, 1e-3);
        out.x = a.x + (b.x - a.x) * t;
        out.z = a.z + (b.z - a.z) * t;
        out.tx = b.tx;
        out.tz = b.tz;
        return;
      }
      left -= seg;
      i++;
    }
    const e = lane.pts[lane.pts.length - 1]!;
    out.x = e.x;
    out.z = e.z;
    out.tx = e.tx;
    out.tz = e.tz;
  }

  private advance(): void {
    const pos = this.v.phys.pos;
    for (let guard = 0; guard < 60; guard++) {
      const pts = this.lane.pts;
      if (this.i >= pts.length - 1) {
        this.lane = this.next ?? this.pickNext(this.lane);
        this.next = null;
        this.i = 0;
        continue;
      }
      const q = pts[this.i + 1]!;
      if ((pos.x - q.x) * q.tx + (pos.z - q.z) * q.tz > -1.5) this.i++;
      else break;
    }
  }

  step(dt: number, w: DriverWorld): void {
    const v = this.v;
    const p = v.phys;
    const inp = p.input;
    inp.handbrake = false;
    inp.boost = false;
    this.panic = Math.max(0, this.panic - dt);
    this.blockedByPerson = Math.max(0, this.blockedByPerson - dt);
    if (this.mode === 'stop') {
      inp.throttle = 0;
      inp.steer = 0;
      inp.brake = p.forwardSpeed > 0.8 ? 1 : 0;
      return;
    }

    this.advance();
    const here = this.lane.pts[Math.min(this.i, this.lane.pts.length - 1)]!;
    if (Math.hypot(here.x - p.pos.x, here.z - p.pos.z) > 16) this.rejoin();

    const speed = Math.max(0, p.forwardSpeed);
    const chasing = this.mode === 'pursue' && this.target;
    const tgt = _a;
    let desired = this.lane.speed * this.speedScale * (this.panic > 0 || this.mode === 'flee' ? 1.45 : 1);
    let direct = false;
    if (chasing) {
      const t = this.target!;
      const dt2 = Math.hypot(t.x - p.pos.x, t.z - p.pos.z);
      if (dt2 < 55) {
        // close: go straight for it
        tgt.x = t.x;
        tgt.z = t.z;
        direct = true;
        desired = Math.min(desired * 1.2, 6 + dt2 * 0.7);
      }
    }
    if (!direct) {
      this.ahead(5 + speed * 0.55, tgt);
      // slow for bends ahead
      this.ahead(10 + speed * 1.3, _b);
      const cos = here.tx * _b.tx + here.tz * _b.tz;
      const bend = Math.acos(Math.max(-1, Math.min(1, cos)));
      desired *= 1 - Math.min(0.7, bend / 1.3);
    }

    // look for things in the way
    const fx = p.fwd.x;
    const fz = p.fwd.z;
    const rx = p.right.x;
    const rz = p.right.z;
    const half = v.spec.body[2];
    const look = 6 + speed * 1.9;
    for (const o of w.vehicles) {
      if (o === v || !o.active) continue;
      const dx = o.phys.pos.x - p.pos.x;
      const dz = o.phys.pos.z - p.pos.z;
      const f = dx * fx + dz * fz;
      if (f <= 0 || f > look + 6) continue;
      const u = dx * rx + dz * rz;
      if (Math.abs(u) > v.spec.body[0] + o.spec.body[0] + 0.5) continue;
      if (chasing && o.driver === 'player') continue;
      const gap = f - half - o.spec.body[2];
      desired = Math.min(desired, Math.max(0, (gap - 2.2) * 0.9));
    }
    for (const o of w.obstacles) {
      const dx = o.x - p.pos.x;
      const dz = o.z - p.pos.z;
      const f = dx * fx + dz * fz;
      if (f <= 0 || f > look) continue;
      const u = dx * rx + dz * rz;
      if (Math.abs(u) > v.spec.body[0] + o.r + 0.4) continue;
      if (chasing && !o.person) continue;
      const gap = f - half - o.r;
      desired = Math.min(desired, Math.max(0, (gap - 2) * 0.8));
      if (o.person && gap < 9) this.blockedByPerson = 0.5;
    }

    // steering: angle to the target in the car's frame
    const dx = tgt.x - p.pos.x;
    const dz = tgt.z - p.pos.z;
    const ang = Math.atan2(dx * rx + dz * rz, dx * fx + dz * fz);
    const s = v.spec;
    const maxSteer = ((s.steerLowDeg + (s.steerHighDeg - s.steerLowDeg) * Math.min(1, speed / 30)) * Math.PI) / 180;
    let steer = Math.max(-1, Math.min(1, ang / Math.max(0.05, maxSteer)));
    // a target behind needs a tighter turn and less speed
    if (Math.abs(ang) > 1.2) desired = Math.min(desired, 7);

    // stuck: wants to go, is not going
    if (desired > 2 && speed < 0.6 && this.reverseT <= 0) this.stuck += dt;
    else if (speed > 2) this.stuck = 0;
    if (this.stuck > 2.5 && this.reverseT <= 0) {
      this.reverseT = 1.6;
      this.stuck = 0;
    }
    if (this.reverseT > 0) {
      this.reverseT -= dt;
      inp.throttle = 0;
      inp.brake = 1;
      inp.steer = -steer;
      return;
    }

    const err = desired - p.forwardSpeed;
    if (desired < 0.4) {
      inp.throttle = 0;
      inp.brake = p.forwardSpeed > 0.8 ? 1 : 0;
    } else if (err > 0) {
      inp.throttle = Math.min(1, 0.25 + err * 0.3);
      inp.brake = 0;
    } else {
      inp.throttle = 0;
      inp.brake = err < -1.5 ? Math.min(1, -err * 0.25) : 0;
    }
    if (chasing && direct && Math.abs(ang) < 0.25 && speed > 12) inp.boost = true;
    // gentle steering at speed so traffic does not weave
    if (!chasing) steer *= speed > 12 ? 0.8 : 1;
    inp.steer = steer;
  }
}

const _a = { x: 0, z: 0, tx: 0, tz: 1 };
const _b = { x: 0, z: 0, tx: 0, tz: 1 };
