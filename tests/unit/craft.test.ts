// Boats and helicopters, headless: a boat floats level, goes, turns and
// leans into the turn; a helicopter sits until its rotor is up, climbs, holds
// its height by itself, flies the way it points and drops when she leaves.

import { beforeAll, describe, expect, it } from 'vitest';
import { BOAT, HELI } from '../../src/vehicles/craft';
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
