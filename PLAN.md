# Plan

Gullhaven Joyride: a small, dense, sunny seaside sandbox in the browser. No missions; the fun is driving, running about and causing harmless trouble.

## Approach

- Three.js for rendering, Rapier (compat build, WASM inlined) for physics, plain HTML/CSS for the interface, Web Audio for every sound.
- Everything visible is generated in code from a seeded layout file, so the download stays small and the city is identical on every load.
- Physics steps at a fixed 60 Hz; rendering interpolates between steps.
- Vehicles use a custom arcade ray-cast model on a Rapier rigid body (four suspension rays, a grip curve, drift hysteresis, air levelling). It is tuned by feel and checked by headless physics tests in Node.
- The hero is a kinematic capsule driven by Rapier's character controller, wearing a code-built low-poly rig with procedural animation.

## Milestones

| Tag | Result |
|---|---|
| m1-drive | Test ground, one car, follow camera, get in and out, hero capsule, live link |
| m2-city | Five districts, loop road, collisions, sky, water, day and night |
| m3-hero | Finished hero, six vehicles, effects, sound |
| m4-alive | Traffic, pedestrians, gulls, props, ramps, foam cannon |
| m5-trouble | Bother and Wardens, radio, chips, toys, photo mode |
| m6-polish | Performance, menus, bug fixing, README |

If time runs short, cut in this order: golden chips, gamepad, district toys, respray, photo mode, third radio station, scooter, climbing.
