// Driving-feel checklist from the brief, measured on headless physics.

import { beforeAll, describe, expect, it } from 'vitest';
import { VEHICLES, type VehicleKind } from '../../src/config/tuning';

/** Everything with wheels (boats and the helicopter have their own tests in craft.test.ts). */
const WHEELED = (Object.keys(VEHICLES) as VehicleKind[]).filter((k) => (VEHICLES[k].mode ?? 'car') === 'car');
import { CARS, tunedSpec } from '../../src/shop/catalogue';
import { init, makeRig, MPH } from './drivingHarness';

beforeAll(async () => {
  await init();
});

function zeroToSixty(kind: VehicleKind): number {
  const rig = makeRig(kind);
  rig.car.input.throttle = 1;
  let t = 0;
  while (rig.car.forwardSpeed < 60 * MPH && t < 20) {
    rig.step();
    t += 1 / 60;
  }
  return t;
}

describe('driving feel', () => {
  it('Swift Nine does 0 to 60 mph in about 4 seconds', () => {
    const t = zeroToSixty('swift');
    console.log(`swift 0-60: ${t.toFixed(2)} s`);
    expect(t).toBeGreaterThan(3.3);
    expect(t).toBeLessThan(4.7);
  });

  it('every car settles level and still on flat ground', () => {
    for (const kind of WHEELED) {
      const rig = makeRig(kind);
      rig.step(120);
      const c = rig.car;
      expect(c.up.y, kind).toBeGreaterThan(0.995);
      expect(c.speed, kind).toBeLessThan(0.3);
      expect(c.groundedCount, kind).toBe(4);
      // Body clears the ground
      expect(c.pos.y, kind).toBeGreaterThan(0.2);
    }
  });

  it('accelerates to a sensible top speed and stays straight', () => {
    for (const kind of WHEELED) {
      const rig = makeRig(kind);
      rig.car.input.throttle = 1;
      rig.step(60 * 25);
      const c = rig.car;
      const spec = VEHICLES[kind];
      expect(c.forwardSpeed, kind).toBeGreaterThan(spec.topSpeed * 0.85);
      expect(c.forwardSpeed, kind).toBeLessThan(spec.topSpeed * 1.08);
      expect(Math.abs(c.pos.x), `${kind} drift sideways`).toBeLessThan(3);
      expect(c.up.y, kind).toBeGreaterThan(0.98);
    }
  });

  it('steering tightens at low speed and calms at high speed', () => {
    const radius = (speed: number) => {
      const rig = makeRig('brannigan');
      rig.car.body.setLinvel({ x: 0, y: 0, z: speed }, true);
      rig.car.input.throttle = 0.6;
      // Hold speed roughly constant by toggling throttle
      rig.car.input.steer = 1;
      let yawRate = 0;
      for (let i = 0; i < 240; i++) {
        rig.car.input.throttle = rig.car.speed < speed ? 1 : 0;
        rig.step();
        if (i > 180) yawRate += Math.abs(rig.car.body.angvel().y) / 60;
      }
      const v = rig.car.speed;
      return v / Math.max(1e-3, yawRate);
    };
    const slow = radius(6);
    const fast = radius(30);
    console.log(`turn radius slow ${slow.toFixed(1)} m, fast ${fast.toFixed(1)} m`);
    expect(slow).toBeLessThan(12);
    expect(fast).toBeGreaterThan(slow * 3);
  });

  it('handbrake at speed starts a controllable slide that recovers', () => {
    const rig = makeRig('swift');
    const c = rig.car;
    c.input.throttle = 1;
    rig.step(60 * 3);
    const speed0 = c.speed;
    c.input.handbrake = true;
    c.input.steer = 1;
    c.input.throttle = 0.4;
    let slid = false;
    let maxYaw = 0;
    for (let i = 0; i < 45; i++) {
      rig.step();
      if (c.sliding) slid = true;
      maxYaw = Math.max(maxYaw, Math.abs(c.body.angvel().y));
    }
    c.input.handbrake = false;
    c.input.steer = -0.5; // counter-steer
    c.input.throttle = 0.6;
    for (let i = 0; i < 60; i++) rig.step();
    c.input.steer = 0;
    rig.step(120);
    console.log(`handbrake: speed0 ${speed0.toFixed(1)}, max yaw ${maxYaw.toFixed(2)} rad/s, sliding now ${c.sliding}`);
    expect(slid).toBe(true);
    expect(maxYaw).toBeGreaterThan(0.8);
    expect(maxYaw).toBeLessThan(4);
    expect(c.sliding).toBe(false);
    expect(c.up.y).toBeGreaterThan(0.95);
    expect(c.speed).toBeGreaterThan(5);
  });

  it('does not flip on kerbs taken at an angle', () => {
    for (const kind of ['pip', 'loaf', 'drizzle', 'swift', 'wasp'] as VehicleKind[]) {
      for (const angle of [0.25, 0.6, 1.1]) {
        const rig = makeRig(kind);
        // A long 15 cm kerb across the road at an angle
        rig.kerb(0, 25, 40, 0.15, 0.15, angle);
        rig.kerb(0, 45, 40, 0.15, 0.15, -angle);
        const c = rig.car;
        c.input.throttle = 1;
        let minUp = 1;
        for (let i = 0; i < 60 * 5; i++) {
          c.input.steer = Math.sin(i / 30) * 0.6;
          rig.step();
          minUp = Math.min(minUp, c.up.y);
        }
        expect(minUp, `${kind} at ${angle}`).toBeGreaterThan(0.75);
      }
    }
  });

  it('recovers from a head-on crash within 2 seconds', () => {
    for (const kind of ['swift', 'brannigan', 'pip', 'loaf'] as VehicleKind[]) {
      const rig = makeRig(kind);
      rig.wall(0, 40, 10, 1, 3);
      const c = rig.car;
      c.input.throttle = 1;
      let hit = -1;
      let i = 0;
      for (; i < 60 * 8; i++) {
        rig.step();
        if (c.pos.z > 30 && c.forwardSpeed < 3 && hit < 0) hit = i;
        if (hit >= 0) break;
      }
      expect(hit, `${kind} reached the wall`).toBeGreaterThan(0);
      // Reverse away
      c.input.throttle = 0;
      c.input.brake = 1;
      let recovered = -1;
      for (let j = 0; j < 60 * 3; j++) {
        rig.step();
        if (c.forwardSpeed < -3 && c.up.y > 0.9) {
          recovered = j;
          break;
        }
      }
      console.log(`${kind} crash recovery ${(recovered / 60).toFixed(2)} s`);
      expect(recovered, kind).toBeGreaterThan(0);
      expect(recovered / 60, kind).toBeLessThan(2);
    }
  });

  it('lands a ramp jump upright', () => {
    for (const kind of ['swift', 'pip', 'loaf', 'wasp', 'drizzle'] as VehicleKind[]) {
      const rig = makeRig(kind);
      rig.ramp(0, 60, 8, 10, 2.6);
      const c = rig.car;
      c.input.throttle = 1;
      c.input.boost = true;
      let airborne = 0;
      let minUp = 1;
      for (let i = 0; i < 60 * 9; i++) {
        rig.step();
        if (c.groundedCount === 0) airborne++;
        if (i > 60) minUp = Math.min(minUp, c.up.y);
      }
      expect(airborne, `${kind} airborne frames`).toBeGreaterThan(20);
      expect(c.up.y, `${kind} final`).toBeGreaterThan(0.95);
      expect(minUp, `${kind} min up`).toBeGreaterThan(0.5);
    }
  });

  it('a fully upgraded car of hers is quicker and still stays on its wheels', () => {
    const max = { engine: 3, grip: 2, armour: 2, nitro: 1 };
    for (const { kind } of CARS) {
      const spec = tunedSpec(kind, max);
      // flat out with boost, then full lock at speed
      const rig = makeRig(kind, 0, 0, 0, spec);
      const c = rig.car;
      c.input.throttle = 1;
      c.input.boost = true;
      rig.step(60 * 6);
      const fast = c.forwardSpeed;
      c.input.boost = false;
      c.input.steer = 1;
      let minUp = 1;
      for (let i = 0; i < 60 * 4; i++) {
        rig.step();
        minUp = Math.min(minUp, c.up.y);
      }
      const stock = makeRig(kind);
      stock.car.input.throttle = 1;
      stock.car.input.boost = true;
      stock.step(60 * 6);
      console.log(`${kind}: ${(fast / MPH).toFixed(0)} mph after 6 s upgraded, ${(stock.car.forwardSpeed / MPH).toFixed(0)} stock; min up ${minUp.toFixed(2)}`);
      expect(fast, kind).toBeGreaterThan(stock.car.forwardSpeed);
      expect(minUp, `${kind} min up in a full-lock turn`).toBeGreaterThan(0.6);
    }
  });

  it('rights itself when left upside down', () => {
    const rig = makeRig('brannigan');
    const c = rig.car;
    c.body.setRotation({ x: 0, y: 0, z: 1, w: 0 }, true);
    c.body.setTranslation({ x: 0, y: 1.5, z: 0 }, true);
    rig.step(60 * 4);
    expect(c.up.y).toBeGreaterThan(0.95);
  });

  it('parked car holds still on a slope', () => {
    const rig = makeRig('loaf');
    rig.world.gravity = { x: 0, y: -16, z: 2.5 }; // ~9 degree slope equivalent
    rig.step(60 * 3);
    expect(rig.car.speed).toBeLessThan(0.5);
  });
});
