# Decisions

Ambiguities settled during the build, newest last.

1. **Repository location.** The game lives in its own repository (`~/gullhaven-joyride`, GitHub `eddiebullock/gullhaven-joyride`), not inside the `playground` monorepo. Pages from a monorepo folder would force the whole monorepo public.
2. **Repository visibility.** Created private. GitHub Pages on a private repository needs a paid plan; the brief says to ask before going public, so that is asked rather than assumed.
3. **Playwright browser.** Locally the tests drive the installed Google Chrome (`channel: 'chrome'`) to avoid a large browser download; CI installs Playwright's own Chromium.
4. **Toolchain versions.** TypeScript 7 (native compiler), Vite 8, Vitest 5, Three r188, Rapier compat 0.21: the current releases on 2026-12-24.
5. **Vehicle model.** A custom arcade ray-cast vehicle on a Rapier dynamic body instead of Rapier's `DynamicRayCastVehicleController`. It gives direct control over grip curves, drift hysteresis, air levelling and anti-flip help, which matter more than realism here.
6. **Driving side.** Gullhaven drives on the left and its cars are right-hand drive, so the hero exits on the right. It suits a British seaside resort.
7. **Hero collisions.** The hero's collider takes no part in the physics solver; the character controller does its own queries. A car meeting a kinematic body would otherwise stop dead as if it hit a wall. Car-on-hero hits are detected in code and trigger the tumble.
8. **Font.** Fredoka (SIL Open Font License 1.1) from `@fontsource-variable/fredoka`, bundled by Vite. Recorded in CREDITS.md. (Replaced by Anton and Oswald in decision 10.)
9. **Title and hero (requested).** The game is called **Smal Joyride** ("Smal" is a nickname, spelled that way on purpose), tagline "She smashes everything." The hero is named Smal to match. Repository, URL and city name (Gullhaven) are unchanged.
10. **Art direction (requested).** Moved from chunky low-poly toward a cinematic, sun-soaked stylised look: physically based materials, procedural texture arrays (detail, normal and glass masks) generated in code, sky-lit reflections, bloom and grading. Fonts are now Anton and Oswald (both SIL OFL 1.1); Fredoka is gone.
11. **Scope loosened (requested).** Police with a wanted meter replace the Promenade Wardens and the kettle; guns with keyboard auto-aim and punching join the foam cannon; stealing (carjacking, shop tills, dropped cash), health, money and respawning are in. Tone stays cartoonish: no blood, people ragdoll and get up. A menu toggle still switches the police off for pure roaming.
12. **What stays original regardless.** The game still does not reproduce any existing game's name, logo, typeface, HUD design, map, characters or music. Genre mechanics are fair game; another game's specific identity is not.
13. **One heightfield for land and sea bed.** The whole map is a 4 m grid used both as the Rapier heightfield and as the visible ground, with identical triangle diagonals, so wheels and feet always meet what you see. Roads, junctions and zones are flattened into it.
14. **Roads agree with each other.** Road heights come from the land, smoothed, then pinned so every junction and every unmarked crossing has one height, then limited in grade. Junctions are paved with the outline of the roads meeting there rather than discs.
15. **Kerbs are physical.** Pavements and kerb stones are thin triangle meshes in the physics world, so cars bump up kerbs and feet stand on the pavement instead of sinking into it.
16. **Signs are painted at load.** Shop signs, neon and billboards are drawn into one canvas atlas with the bundled fonts, so the city has readable signage with no image files.
17. **Reflections use a calmer sky.** The reflection map is rendered from the sky with colour reduced by half and a warm ground bounce below the horizon. A plain sky probe turned every shaded dark surface navy.
18. **End-to-end tests wait on game time.** Software rendering in CI can run far below real time, so the smoke test holds keys until the simulation has advanced, not for a fixed number of milliseconds.
19. **One rig for every person.** Smal, pedestrians and police share one procedural rig: 21 bones, rigid skinning (each vertex belongs to exactly one bone), one draw call per person. Looks (hair, clothes, build, uniform) are data, so a crowd costs no art. Animation is a blend of hand-written poses plus overlays, not keyframes.
20. **Wheels are instanced.** Every wheel in the city is an instance in one mesh per wheel size, so twenty cars cost a handful of draw calls instead of eighty.
21. **All sound is synthesised.** Engines, tyres, impacts, guns, sirens, ambience and three radio stations (Breakwater, Neon Tide, Low Cloud) are generated with Web Audio at run time. There are no audio files to license or download.
22. **The chase camera stays above water.** The sea surface is drawn one-sided, so the camera is held just above it when a car sinks; from below you would see the sea bed under an empty sky.
