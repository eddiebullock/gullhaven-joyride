// Handling traces for tuning. Run with: TRACE=1 npx vitest run trace --silent=false
import { it as baseIt } from 'vitest';
const it = process.env.TRACE ? baseIt : baseIt.skip;
import { init, makeRig } from './drivingHarness';
it('trace', async () => {
  await init();
  for (const kind of ['brannigan','swift','pip'] as const) {
    const rig = makeRig(kind);
    rig.car.body.setLinvel({ x: 0, y: 0, z: 30 }, true);
    rig.car.input.steer = 1;
    const out: string[] = [];
    for (let i = 0; i < 240; i++) {
      rig.car.input.throttle = rig.car.speed < 30 ? 1 : 0;
      rig.step();
      if (i % 20 === 0) out.push(`t${(i/60).toFixed(2)} v${rig.car.speed.toFixed(1)} fwd${rig.car.forwardSpeed.toFixed(1)} yaw${rig.car.body.angvel().y.toFixed(2)} slide${rig.car.sliding?1:0} steer${(rig.car.steerAngle*57.3).toFixed(1)} up${rig.car.up.y.toFixed(2)}`);
    }
    console.log(kind + '\n' + out.join('\n'));
  }
});
it('drift trace', async () => {
  await init();
  for (const kind of ['swift','brannigan','pip'] as const) {
    const rig = makeRig(kind);
    const c = rig.car;
    c.input.throttle = 1; rig.step(60*3);
    const out: string[] = [];
    for (let i = 0; i < 300; i++) {
      c.input.handbrake = i < 25; c.input.steer = i < 150 ? 1 : (i < 200 ? -0.4 : 0); c.input.throttle = 1;
      rig.step();
      if (i % 20 === 0) out.push(`t${(i/60).toFixed(2)} v${c.speed.toFixed(1)} fwd${c.forwardSpeed.toFixed(1)} yaw${c.body.angvel().y.toFixed(2)} slide${c.sliding?1:0} steer${(c.steerAngle*57.3).toFixed(1)} up${c.up.y.toFixed(2)}`);
    }
    console.log('DRIFT ' + kind + '\n' + out.join('\n'));
  }
});
