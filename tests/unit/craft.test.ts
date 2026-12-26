// Boats and aircraft, headless: a boat floats level, goes, turns and leans
// into the turn; a helicopter sits until its rotor is up, climbs, holds its
// height by itself, flies the way it points and drops when she leaves; the
// plane rolls, lifts off only when fast enough, cruises level, banks round,
// lands by itself and turns back at the edge of the map.

import { beforeAll, describe, expect, it } from 'vitest';
import { BOAT, HELI, PLANE } from '../../src/vehicles/craft';
import { init, makeRig } from './drivingHarness';

const SEA = 2.5;

describe('the boat', () => {
  beforeAll(init);

  it('floats level at its draft', () => {
    const rig = makeRig('skipjack');
    rig.car.sea = SEA;
    rig.step(240);
    const hull = rig.car.spec.body[1];
    expect(rig.car.pos.y).toBeGreaterThan(SEA - BOAT.draft + hull - 0.12);
    expect(rig.car.pos.y).toBeLessThan(SEA - BOAT.draft + hull + 0.12);
    expect(rig.car.up.y).toBeGreaterThan(0.99);
    expect(rig.car.speed).toBeLessThan(0.2);
  });

  it('goes, carves a turn leaning into it, and stays upright', () => {
    const rig = makeRig('skipjack');
    const c = rig.car;
    c.sea = SEA;
    rig.step(120);
    c.input.throttle = 1;
    rig.step(60 * 8);
    console.log('boat after 8 s', c.forwardSpeed.toFixed(1), 'm/s');
    expect(c.forwardSpeed).toBeGreaterThan(c.spec.topSpeed * 0.85);
    expect(c.up.y).toBeGreaterThan(0.95);
    // hard right: it turns right, the right side goes down, and the slide stays small
    c.input.steer = 1;
    let minUp = 1;
    for (let i = 0; i < 120; i++) {
      rig.step();
      minUp = Math.min(minUp, c.up.y);
    }
    const yawRate = c.body.angvel().y;
    const sideways = Math.abs(c.vel.dot(c.right)) / c.speed;
    console.log('boat turning: yaw rate', yawRate.toFixed(2), 'right.y', c.right.y.toFixed(3), 'slide', sideways.toFixed(2));
    expect(yawRate).toBeLessThan(-0.8);
    expect(c.right.y).toBeLessThan(-0.03);
    expect(sideways).toBeLessThan(0.35);
    expect(minUp).toBeGreaterThan(0.85);
  });

  it('goes nowhere on dry land', () => {
    const rig = makeRig('skipjack');
    rig.car.sea = null;
    rig.step(60);
    rig.car.input.throttle = 1;
    rig.step(180);
    expect(rig.car.speed).toBeLessThan(0.5);
  });
});

describe('the helicopter', () => {
  beforeAll(init);

  it('sits until the rotor is up, climbs on Space and then holds its height', () => {
    const rig = makeRig('kestrel');
    const c = rig.car;
    c.sea = 0;
    rig.step(60);
    const ground = c.pos.y;
    // Space with nobody aboard does nothing
    c.input.handbrake = true;
    rig.step(120);
    expect(c.pos.y).toBeLessThan(ground + 0.1);
    c.occupied = true;
    rig.step(Math.ceil(60 * HELI.spinUp * HELI.liftAt) + 120);
    expect(c.rotor).toBeGreaterThan(HELI.liftAt);
    expect(c.flying).toBe(true);
    rig.step(120);
    expect(c.pos.y).toBeGreaterThan(ground + 10);
    // let go: it holds where it is
    c.input.handbrake = false;
    rig.step(60);
    const held = c.pos.y;
    rig.step(180);
    console.log('heli hover drift over 3 s', (c.pos.y - held).toFixed(2), 'm');
    expect(Math.abs(c.pos.y - held)).toBeLessThan(0.6);
    expect(c.up.y).toBeGreaterThan(0.98);
  });

  it('flies the way it points, tilting forward and banking into turns', () => {
    const rig = makeRig('kestrel');
    const c = rig.car;
    c.sea = 0;
    c.occupied = true;
    c.input.handbrake = true;
    rig.step(60 * 5);
    c.input.handbrake = false;
    rig.step(60);
    const y0 = c.pos.y;
    c.input.throttle = 1;
    let minFwdY = 0;
    for (let i = 0; i < 60 * 5; i++) {
      rig.step();
      minFwdY = Math.min(minFwdY, c.fwd.y);
    }
    console.log('heli after 5 s forward', c.forwardSpeed.toFixed(1), 'm/s, height change', (c.pos.y - y0).toFixed(2));
    expect(c.forwardSpeed).toBeGreaterThan(HELI.speed * 0.85);
    // nose dipped while it picked up speed, and it kept its height
    expect(minFwdY).toBeLessThan(-0.12);
    expect(Math.abs(c.pos.y - y0)).toBeLessThan(2);
    c.input.steer = 1;
    rig.step(90);
    expect(c.body.angvel().y).toBeLessThan(-1);
    expect(c.right.y).toBeLessThan(-0.15);
    expect(c.up.y).toBeGreaterThan(0.85);
  });

  it('stays put when she gets out with the rotor still turning', () => {
    const rig = makeRig('kestrel');
    const c = rig.car;
    c.sea = 0;
    c.occupied = true;
    rig.step(60 * 4);
    const ground = c.pos.y;
    // getting out leaves the handbrake (Space, climb) held on
    c.occupied = false;
    c.input.handbrake = true;
    rig.step(60 * 3);
    expect(c.pos.y).toBeLessThan(ground + 0.2);
  });

  it('drops when she gets out in mid-air', () => {
    const rig = makeRig('kestrel');
    const c = rig.car;
    c.sea = 0;
    c.occupied = true;
    c.input.handbrake = true;
    rig.step(60 * 5);
    const high = c.pos.y;
    c.input.handbrake = false;
    c.occupied = false;
    rig.step(60 * 8);
    expect(c.rotor).toBeLessThan(0.1);
    expect(c.pos.y).toBeLessThan(high - 5);
  });
});

describe('the plane', () => {
  beforeAll(init);

  /** On the ground, propeller up, rolling flat out until it is fast enough, then Space. */
  function airborne(rig: ReturnType<typeof makeRig>): number {
    const c = rig.car;
    c.sea = -50;
    c.occupied = true;
    rig.step(60);
    const ground = c.pos.y;
    c.input.throttle = 1;
    let t = 0;
    while (c.forwardSpeed < PLANE.rotate + 1 && t < 60 * 20) {
      rig.step();
      t++;
    }
    c.input.handbrake = true;
    rig.step(60 * 4);
    c.input.handbrake = false;
    c.input.throttle = 0;
    return ground;
  }

  it('sits still, rolls on W and stays on the ground without Space', () => {
    const rig = makeRig('puffin');
    const c = rig.car;
    c.sea = -50;
    rig.step(120);
    const ground = c.pos.y;
    expect(c.speed).toBeLessThan(0.1);
    expect(c.up.y).toBeGreaterThan(0.99);
    // nobody aboard: the engine is off
    c.input.throttle = 1;
    rig.step(60);
    expect(c.speed).toBeLessThan(0.3);
    c.occupied = true;
    const x0 = c.pos.z;
    rig.step(60 * 8);
    console.log('plane after 8 s of throttle on the ground', c.forwardSpeed.toFixed(1), 'm/s over', (c.pos.z - x0).toFixed(0), 'm');
    expect(c.forwardSpeed).toBeGreaterThan(PLANE.rotate);
    expect(c.pos.y).toBeLessThan(ground + 0.15);
    expect(c.flying).toBe(false);
    // brakes bring it to a stop, and holding them pushes it back, slowly
    c.input.throttle = 0;
    c.input.brake = 1;
    let slowest = Infinity;
    for (let i = 0; i < 60 * 9; i++) {
      rig.step();
      slowest = Math.min(slowest, Math.abs(c.forwardSpeed));
    }
    expect(slowest).toBeLessThan(1);
    expect(c.forwardSpeed).toBeLessThan(0);
    expect(c.forwardSpeed).toBeGreaterThan(-PLANE.reverse - 0.5);
    // let go: it stays put
    c.input.brake = 0;
    rig.step(120);
    expect(c.speed).toBeLessThan(0.3);
  });

  it('a bump on the take-off roll drops it back on its wheels', () => {
    const rig = makeRig('puffin');
    const c = rig.car;
    c.sea = -50;
    rig.step(120);
    const ground = c.pos.y;
    c.occupied = true;
    c.input.throttle = 1;
    rig.step(60 * 3);
    // a kick upwards and nose-up, as a seam in the ground once gave it
    const v = c.body.linvel();
    c.body.setLinvel({ x: v.x, y: 3, z: v.z }, true);
    c.body.setAngvel({ x: -1.2, y: 0, z: 0 }, true);
    let highest = 0;
    for (let i = 0; i < 60 * 3; i++) {
      rig.step();
      highest = Math.max(highest, c.pos.y - ground);
      expect(c.flying).toBe(false);
    }
    console.log('plane bump: rose', highest.toFixed(2), 'm, now', (c.pos.y - ground).toFixed(2), 'm up at', c.forwardSpeed.toFixed(1), 'm/s');
    expect(c.pos.y).toBeLessThan(ground + 0.15);
    expect(c.up.y).toBeGreaterThan(0.99);
  });

  it('lifts off on Space, then cruises level by itself', () => {
    const rig = makeRig('puffin');
    const c = rig.car;
    const ground = airborne(rig);
    expect(c.flying).toBe(true);
    expect(c.pos.y).toBeGreaterThan(ground + 25);
    rig.step(60 * 3);
    const y0 = c.pos.y;
    rig.step(60 * 6);
    console.log('plane cruising:', c.forwardSpeed.toFixed(1), 'm/s, height change over 6 s', (c.pos.y - y0).toFixed(2), 'up.y', c.up.y.toFixed(3));
    expect(Math.abs(c.pos.y - y0)).toBeLessThan(2);
    expect(c.forwardSpeed).toBeGreaterThan(PLANE.stall + 8);
    expect(c.up.y).toBeGreaterThan(0.97);
  });

  it('banks right and turns right, then rolls level again', () => {
    const rig = makeRig('puffin');
    const c = rig.car;
    airborne(rig);
    c.input.steer = 1;
    rig.step(90);
    console.log('plane turning: yaw rate', c.body.angvel().y.toFixed(2), 'right.y', c.right.y.toFixed(2));
    expect(c.body.angvel().y).toBeLessThan(-0.6);
    expect(c.right.y).toBeLessThan(-0.4);
    c.input.steer = 0;
    rig.step(120);
    expect(Math.abs(c.body.angvel().y)).toBeLessThan(0.15);
    expect(c.up.y).toBeGreaterThan(0.97);
  });

  it('dives on Shift, sinks when slow, and comes down to land by itself', () => {
    const rig = makeRig('puffin');
    const c = rig.car;
    const ground = airborne(rig);
    // too slow to fly: S with the throttle closed, and it sinks
    c.input.brake = 1;
    const y0 = c.pos.y;
    rig.step(60 * 5);
    console.log('plane slowed to', c.forwardSpeed.toFixed(1), 'm/s, height change', (c.pos.y - y0).toFixed(1));
    expect(c.forwardSpeed).toBeLessThan(PLANE.stall + 2);
    expect(c.pos.y).toBeLessThan(y0 - 3);
    c.input.brake = 0;
    // a dive, then onto its wheels and stop
    c.input.boost = true;
    let landed = false;
    let worstUp = 1;
    for (let i = 0; i < 60 * 30 && !landed; i++) {
      rig.step();
      if (c.pos.y < ground + 3) c.input.boost = false;
      worstUp = Math.min(worstUp, c.up.y);
      landed = !c.flying && c.groundedCount > 0;
    }
    expect(landed).toBe(true);
    c.input.brake = 1;
    for (let i = 0; i < 60 * 12 && c.forwardSpeed > 0.5; i++) rig.step();
    c.input.brake = 0;
    rig.step(120);
    console.log('plane landed: speed', c.speed.toFixed(1), 'up.y', c.up.y.toFixed(3), 'worst up.y', worstUp.toFixed(2));
    expect(c.speed).toBeLessThan(1.5);
    expect(c.up.y).toBeGreaterThan(0.98);
    expect(c.pos.y).toBeLessThan(ground + 0.3);
  });

  it('turns back by itself past the edge of the map', () => {
    const rig = makeRig('puffin');
    const c = rig.car;
    airborne(rig);
    // heading +z, with the fence just behind it: it must come round to head back
    c.fence = { minX: -300, maxX: 300, minZ: -300, maxZ: c.pos.z + 40 };
    let back = false;
    for (let i = 0; i < 60 * 15 && !back; i++) {
      rig.step();
      back = c.vel.z < -10;
    }
    expect(back).toBe(true);
    expect(c.pos.z).toBeLessThan(c.fence.maxZ + 150);
  });
});
