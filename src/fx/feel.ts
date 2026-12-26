// Ties particles and sound to what is happening: tyre smoke and skid marks
// from sliding wheels, sparks and crunches on impacts, splashes, the player's
// engine, horn, radio and the ambience of wherever she is standing.

import { Vector3 } from 'three';
import type { AudioSystem } from '../audio/audio';
import type { CameraRig } from '../camera/rig';
import type { EventBus } from '../core/events';
import type { Input } from '../core/input';
import type { WorldLike } from '../core/types';
import type { Hero } from '../player/hero';
import type { Vehicle } from '../vehicles/vehicle';
import type { Fx } from './fx';

export interface FeelContext {
  fx: Fx;
  audio: AudioSystem;
  events: EventBus;
  input: Input;
  cam: CameraRig;
  world: () => WorldLike;
  hero: () => Hero;
  vehicles: () => readonly Vehicle[];
  night: () => number;
}

interface VehicleFeel {
  air: number;
  wet: boolean;
  lastHit: number;
  scrape: number;
}

const _p = new Vector3();

export class Feel {
  private per = new Map<number, VehicleFeel>();
  private time = 0;
  private sea = 0;
  private seaTimer = 0;
  private heroWet = false;
  private hornOn = false;
  private jingleOn = false;

  constructor(private c: FeelContext) {
    const { events, audio } = c;
    events.on('player:jump', () => audio.play('jump', { volume: 0.6 }));
    events.on('player:chute', (e) => audio.play('whoosh', { volume: e.open ? 0.9 : 0.4, pitch: e.open ? 0.7 : 1.2 }));
    events.on('player:land', (e) => {
      audio.play('land', { volume: Math.min(1, 0.3 + e.speed * 0.08) });
      const h = c.hero();
      if (e.speed > 6) c.fx.dust(h.pos.x, h.pos.y - h.footOffset, h.pos.z, 1);
    });
    events.on('player:tumble', (e) => audio.play('thud', { volume: Math.min(1, 0.4 + e.intensity * 0.1) }));
    events.on('player:enter', () => {
      audio.play('door');
      audio.radioOn(true);
    });
    events.on('player:exit', () => {
      audio.play('door', { pitch: 0.9 });
      audio.radioOn(false);
      this.setHorn(false, null);
      this.setJingle(false);
    });
    events.on('vehicle:impact', (e) => this.onImpact(e.vehicleId, e.position, e.intensity, e.isPlayer));
  }

  private state(v: Vehicle): VehicleFeel {
    let s = this.per.get(v.id);
    if (!s) {
      s = { air: 0, wet: false, lastHit: -1, scrape: 0 };
      this.per.set(v.id, s);
    }
    return s;
  }

  private onImpact(id: number, pos: Vector3, intensity: number, isPlayer: boolean): void {
    const v = this.c.vehicles().find((o) => o.id === id);
    if (!v) return;
    const s = this.state(v);
    if (intensity < 0.15) return;
    const fx = this.c.fx;
    // contact force events arrive every step while touching; throttle them
    if (this.time - s.lastHit < 0.18) {
      if (intensity > 0.4) fx.impact(pos.x, pos.y + 0.3, pos.z, intensity * 0.3);
      return;
    }
    s.lastHit = this.time;
    fx.impact(pos.x, pos.y + 0.3, pos.z, intensity);
    const near = this.closeness(pos);
    if (near <= 0) return;
    const vol = Math.min(1, 0.2 + intensity * 0.25) * near * (isPlayer ? 1 : 0.7);
    this.c.audio.play(intensity > 1.2 ? 'crunch' : 'impact', { volume: vol, pitch: 0.85 + Math.random() * 0.3 });
    if (intensity > 2.5 && isPlayer) this.c.audio.play('glass', { volume: 0.5 * near });
  }

  /** 1 next to the camera, 0 past 70 m. */
  private closeness(p: Vector3): number {
    const d = p.distanceTo(this.c.cam.camera.position);
    return Math.max(0, 1 - d / 70);
  }

  private setHorn(on: boolean, v: Vehicle | null): void {
    if (on === this.hornOn) return;
    this.hornOn = on;
    this.c.audio.horn(on, v ? v.spec.horn : [392, 494]);
    if (v) this.c.events.emit('vehicle:horn', { vehicleId: v.id, on });
  }

  private setJingle(on: boolean): void {
    if (on === this.jingleOn) return;
    this.jingleOn = on;
    this.c.audio.jingle(on);
  }

  update(dt: number, paused: boolean, playing: boolean): void {
    if (paused) return;
    this.time += dt;
    const { fx, audio, input } = this.c;
    const world = this.c.world();
    const sea = world.seaLevel;
    const hero = this.c.hero();
    const mine = playing && hero.state === 'driving' ? hero.vehicle : null;

    for (const v of this.c.vehicles()) {
      if (!v.active) continue;
      const s = this.state(v);
      const p = v.phys;
      const near = this.closeness(v.renderPos);
      // tyres
      if (near > 0 || v === mine) {
        for (let i = 0; i < p.wheels.length; i++) {
          const w = p.wheels[i]!;
          const slide = Math.abs(w.slip);
          const spin = Math.abs(w.spinSlip);
          const amount = Math.max((slide - 1.6) / 5, (spin - 0.04) * 5);
          if (!w.grounded || amount <= 0) continue;
          const a = Math.min(1, amount);
          const sp = Math.max(0.1, p.speed);
          fx.skids.mark(`${v.id}:${i}`, w.contact.x, w.contact.y, w.contact.z, p.vel.x / sp, p.vel.z / sp, v.spec.wheelWidth, a);
          fx.tyreSmoke(w.contact.x, w.contact.y + 0.15, w.contact.z, p.vel.x * 0.3, p.vel.z * 0.3, a * 0.8);
        }
      }
      // landings after real air
      if (p.groundedCount === 0) s.air += dt;
      else {
        if (s.air > 0.35) {
          const k = Math.min(1, s.air / 1.5);
          fx.dust(p.pos.x, p.pos.y - 0.3, p.pos.z, 0.6 + k);
          fx.dust(p.pos.x, p.pos.y - 0.3, p.pos.z, 0.6 + k);
          if (near > 0) audio.play('land', { volume: (0.4 + k * 0.6) * near, pitch: 0.7 });
          if (v === mine) this.c.cam.shake(0.15 + k * 0.4);
        }
        s.air = 0;
      }
      // the sea
      if (sea !== null) {
        const wet = s.wet ? p.pos.y < sea + 0.8 : p.pos.y < sea + 0.1;
        if (wet && !s.wet) {
          const size = Math.min(3, 1 + p.speed / 8);
          fx.splash(p.pos.x, p.pos.z, size);
          if (near > 0) audio.play('splash', { volume: Math.min(1, 0.4 + size * 0.2) * near });
        }
        s.wet = wet;
      }
    }

    // her own splash
    if (sea !== null && !hero.vehicle) {
      const feet = hero.pos.y - hero.footOffset;
      const wet = this.heroWet ? feet < sea + 0.4 : feet < sea - 0.2;
      if (wet && !this.heroWet) {
        fx.splash(hero.pos.x, hero.pos.z, 1 + Math.min(2, Math.abs(hero.vel.y) / 6));
        audio.play('splash', { volume: 0.7 });
      }
      this.heroWet = wet;
    }

    // engine, horn, radio
    if (mine) {
      const p = mine.phys;
      const spec = mine.spec;
      let rear = 0;
      for (const w of p.wheels) if (!w.front && w.grounded) rear = Math.max(rear, (Math.abs(w.slip) - 1.5) / 6, Math.abs(w.spinSlip) * 4);
      const gear = (p.speed / spec.topSpeed) * 4.2;
      const inGear = gear - Math.floor(gear);
      const heli = spec.mode === 'heli';
      const boat = spec.mode === 'boat';
      const plane = spec.mode === 'plane';
      audio.engine({
        // the helicopter: one steady beat that rises with the rotor and with a
        // climb; the plane: a propeller drone that rises with the throttle
        active: heli || plane ? p.rotor > 0.02 : true,
        speed: p.speed,
        rpm01: heli
          ? Math.min(1, 0.2 + p.rotor * 0.45 + (p.input.handbrake ? 0.15 : 0) + p.input.throttle * 0.1)
          : plane
            ? Math.min(1, p.rotor * (0.3 + p.input.throttle * 0.4 + (p.flying && p.input.brake <= 0 ? 0.15 : 0)) + Math.min(0.15, p.speed / 400))
            : Math.min(1, 0.15 + (p.speed < 1 ? p.input.throttle * 0.3 : 0.25 + inGear * 0.6) + (p.groundedCount === 0 ? p.input.throttle * 0.3 : 0)),
        throttle: heli || plane ? p.rotor : p.input.throttle,
        boost: p.boosting,
        baseHz: spec.engineHz,
        grit: spec.engineGrit,
        skid: heli || boat || plane ? 0 : Math.min(1, rear),
        airborne: !heli && !plane && p.groundedCount === 0,
      });
      // a boat throws spray behind it
      if (boat && p.inWater && p.speed > 4 && sea !== null) {
        const hz = spec.body[2];
        fx.spray(p.pos.x - p.fwd.x * hz, p.pos.z - p.fwd.z * hz, p.vel.x, p.vel.z, Math.min(1.5, p.speed / 18));
      }
      if (spec.kind === 'drizzle') {
        if (input.pressed('interact')) this.setJingle(!this.jingleOn);
      } else if (spec.kind === 'police' || spec.kind === 'warden') {
        if (input.pressed('interact')) mine.siren = !mine.siren;
      } else this.setHorn(input.held('interact'), mine);
      if (input.pressed('radioNext') || input.pressed('radioPrev')) {
        const name = audio.radioStep(input.pressed('radioNext') ? 1 : -1);
        this.c.events.emit('toast', { text: name, ms: 1400 });
      }
    } else {
      audio.engine({ active: false, speed: 0, rpm01: 0, throttle: 0, boost: false, baseHz: 40, grit: 0, skid: 0, airborne: false });
      this.setHorn(false, null);
    }

    // where are we: count sea samples around the camera now and then
    this.seaTimer -= dt;
    if (this.seaTimer <= 0 && sea !== null) {
      this.seaTimer = 0.5;
      const c = _p.copy(this.c.cam.camera.position);
      let wetN = 0;
      for (let i = 0; i < 12; i++) {
        const r = i < 6 ? 25 : 70;
        const a = (i / 6) * Math.PI * 2;
        if (world.heightAt(c.x + Math.cos(a) * r, c.z + Math.sin(a) * r) < sea) wetN += i < 6 ? 1.4 : 0.6;
      }
      this.sea = Math.min(1, wetN / 7);
    }
    fx.setLight(1 - this.c.night() * 0.72);
    audio.ambience({ sea: playing ? this.sea : this.sea * 0.6, night: this.c.night(), underwater: false }, dt);
    audio.update();
    fx.update(dt);
  }
}
