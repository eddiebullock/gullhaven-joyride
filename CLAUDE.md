# Gullhaven Joyride: working notes

A browser open-world sandbox: TypeScript (strict), Vite, Three.js, Rapier (`@dimforge/rapier3d-compat`). Static site, no runtime network calls.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Dev server at http://localhost:5173 (`window.__game` is exposed) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest unit and headless-physics tests (Node, no browser) |
| `npm run build` | Production build into `dist/` |
| `npm run test:e2e` | Playwright: builds, serves `dist/` from the subpath `/gullhaven-joyride/`, runs smoke, screenshot and soak specs |
| `npm run zip` | Builds `gullhaven-joyride.zip` for itch.io (`index.html` at the root) |

Add `?debug=1` to any URL to expose `window.__game` in production. `?level=test` loads the flat test ground instead of the city.

## Structure

```
src/
  config/    personal.ts (player-facing names), tuning.ts (every gameplay number), palette.ts
  core/      loop (fixed 60 Hz + interpolation), input, events, save, quality, physics, rng, debug
  world/     layout data (seeded, deterministic), terrain, roads, buildings, water, sky, props
  player/    hero controller, rig and procedural animation, foam cannon
  vehicles/  arcade ray-cast physics, models, damage, effects
  ai/        traffic, pedestrians, gulls, wardens, bother
  camera/    follow and photo cameras
  ui/        title, HUD, minimap, menus (plain DOM + CSS)
  audio/     Web Audio synthesis: engine, effects, radio
tests/unit   Vitest (physics runs headless in Node)
tests/e2e    Playwright
```

## Conventions

- Every handling or gameplay number goes in `src/config/tuning.ts`; every colour in `src/config/palette.ts`; every player-facing name in `src/config/personal.ts`.
- No per-frame allocation in hot paths: reuse module-level scratch vectors (`_v1`, `_q1`, ...) and pools.
- Physics bodies are moved only in `fixedUpdate`; meshes are posed only in `update` using the interpolation alpha.
- Coordinates: metres, +Y up, north is -Z. Sea level is y = 0. Vehicles face local +Z.
- Collision groups live in `src/core/physics.ts` (`G.*`, `groups()`).
- Events are typed in `src/core/events.ts`; add the payload type there before emitting.
- Save data goes through `src/core/save.ts`, which wraps `localStorage` in try/catch.
- No emojis anywhere. No copyrighted names, brands, logos or audio: everything is invented.
- Small commits; `main` must always build and play. Never force-push `main`.
