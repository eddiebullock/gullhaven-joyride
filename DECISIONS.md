# Decisions

Ambiguities settled during the build, newest last.

1. **Repository location.** The game lives in its own repository (`~/gullhaven-joyride`, GitHub `eddiebullock/gullhaven-joyride`), not inside the `playground` monorepo. Pages from a monorepo folder would force the whole monorepo public.
2. **Repository visibility.** Created private. GitHub Pages on a private repository needs a paid plan; the brief says to ask before going public, so that is asked rather than assumed.
3. **Playwright browser.** Locally the tests drive the installed Google Chrome (`channel: 'chrome'`) to avoid a large browser download; CI installs Playwright's own Chromium.
4. **Toolchain versions.** TypeScript 7 (native compiler), Vite 8, Vitest 5, Three r188, Rapier compat 0.21: the current releases on 2026-12-24.
5. **Vehicle model.** A custom arcade ray-cast vehicle on a Rapier dynamic body instead of Rapier's `DynamicRayCastVehicleController`. It gives direct control over grip curves, drift hysteresis, air levelling and anti-flip help, which matter more than realism here.
6. **Driving side.** Gullhaven drives on the left and its cars are right-hand drive, so the hero exits on the right. It suits a British seaside resort.
7. **Hero collisions.** The hero's collider takes no part in the physics solver; the character controller does its own queries. A car meeting a kinematic body would otherwise stop dead as if it hit a wall. Car-on-hero hits are detected in code and trigger the tumble.
8. **Font.** Fredoka (SIL Open Font License 1.1) from `@fontsource-variable/fredoka`, bundled by Vite. Recorded in CREDITS.md.
