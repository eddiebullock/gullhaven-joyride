# Plan

**Smal Joyride** (tagline: *She smashes everything.*): an open-world city sandbox in the browser, set in the seaside city of Gullhaven. No missions; the fun is driving, running about, stealing cars, robbing tills, causing chaos and getting chased by the police.

## Approach

- Three.js for rendering, Rapier (compat build, WASM inlined) for physics, plain HTML/CSS for the interface, Web Audio for every sound.
- Cinematic, sun-soaked stylised look: physically based materials, procedural surface textures (generated in code), sky-lit reflections, bloom and colour grading. Everything is generated in code from a seeded layout file, so the download stays small and the city is identical on every load.
- Physics steps at a fixed 60 Hz; rendering interpolates between steps.
- Vehicles use a custom arcade ray-cast model on a Rapier rigid body, tuned by headless physics tests in Node.
- The hero is a kinematic capsule driven by Rapier's character controller, wearing a code-built rig with procedural animation.

## Milestones

| Tag | Result |
|---|---|
| m1-drive | Test ground, cars, follow camera, get in and out, hero capsule, live link (done) |
| m2-city | Full city: five districts, loop road, collisions, sky, water, day and night, new graphics pipeline |
| m3-hero | Finished hero, all vehicles upgraded, effects, sound |
| m4-alive | Traffic, pedestrians you can shove, rob and carjack, gulls, props, ramps |
| m5-trouble | Police and wanted levels, guns with auto-aim, health and respawn, cash and shop robberies, radio, collectibles, photo mode |
| m6-polish | Performance, menus, bug fixing, README |

If time runs short, cut in this order: collectibles, gamepad, district toys, respray, photo mode, third radio station, scooter, climbing.
