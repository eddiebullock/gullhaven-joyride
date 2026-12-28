# Smal Joyride: evaluation and the mobile and progress brief

Written 24 December 2026, at tag `m6-polish` (commit 7e29e1b). Part 1 is an honest look at where the game stands. Part 2 is the implementation brief built from it: a self-contained prompt that an engineer or agent could pick up cold. Part 3 records what was built from it. Part 4 is the second round: the minimap, challenges, loading time and a glitch sweep, at tag `m8-challenges`.

---

## Part 1: evaluation

### What already works

- Driving is the strongest part: an arcade ray-cast car with drift, boost, jumps and slow motion, a chase camera, crash damage tuned to be forgiving, and 16 kinds of vehicle.
- The city is complete enough to roam: five districts, a pier and big wheel, docks, a lighthouse headland, ramps, smashable street furniture, gulls, traffic, people, police with a five-pip heat system, guns, shop robberies and golden chips to collect.
- It never breaks under test: a 10-minute driving soak (heap flat, no NaN, no errors), smoke, screenshot and feature specs, and 27 unit tests, all in CI before every deploy.
- Budget on a laptop: Low is about 116 draw calls and 398k triangles; Medium about 166 calls and 519k triangles.

### Findings, by area

Severity: **blocker** stops someone playing; **major** hurts the experience a lot; **minor** is polish.

#### A. Mobile (the headline gap)

| # | Finding | Severity |
|---|---|---|
| A1 | There are no touch controls at all. On a phone the title's Play button works, then nothing can be controlled: the game is unplayable. | blocker |
| A2 | The only camera input is a mouse drag on the canvas, gated behind the Mouse look setting. A second finger would fight the first. | blocker |
| A3 | The HUD has no media queries. On a landscape phone (about 844 x 390 CSS px) the 64 px speedometer sits where a right thumb goes, the toast pill wraps off screen, and the key hints describe keys she does not have. | major |
| A4 | The title wordmark is sized from the width only (`17vw`), so on a short landscape screen the wordmark, tagline, dedication and button overflow the height. | major |
| A5 | Prompts say `<kbd>F</kbd> Take the van`: meaningless without a keyboard. | major |
| A6 | Pause, map and photo mode open only from the keyboard (Esc, M, P). The map closes only from the keyboard. Photo mode cannot be driven at all by touch. | blocker |
| A7 | Portrait orientation is unmanaged: the scene renders but the layout assumes landscape. | major |
| A8 | No fullscreen, no home-screen manifest and no Apple web-app meta tags, so browser chrome eats a third of a landscape phone screen. | major |
| A9 | Quality: Auto starts on Medium (shadows, bloom, MSAA post) on every device. A phone with a device pixel ratio of 3 would also run a 4x multisampled half-float post target. The Low tier applies a CSS `filter` to the canvas, which costs a full-screen compositing pass every frame on mobile GPUs. | major |
| A10 | iOS: Web Audio is silenced by the ring/silent switch unless the audio session is set to playback; pinch and double-tap zoom and the long-press callout are not fully suppressed; the AudioContext can be left interrupted after a phone call or app switch. | minor |

#### B. Saving statistics and progress

| # | Finding | Severity |
|---|---|---|
| B1 | Only five things persist: cash, things smashed, golden chips found, best jump and settings. Nothing else she does is remembered: distance, top speed, cars taken, robberies, highest heat, time played. | major |
| B2 | Saves happen only on some events (cash changes, a chip, a record jump, a settings change). Smashes that do not pay, and anything since the last cash change, are lost if the tab is closed or a phone kills it in the background. There is no save on `pagehide` or `visibilitychange`, which are the only events mobile browsers reliably deliver. | major |
| B3 | Where she was is not saved: every session restarts at the seafront at the same time of day. On a phone, where the browser discards background tabs freely, that feels like losing progress. | major |
| B4 | The schema has no migration path. `version: 1` is checked, and any other value silently resets the save. Adding fields safely needs a v2 with a migration from v1, and a separate storage key so an old cached copy of the page can never overwrite a new save with defaults. | major |
| B5 | Progress on her phone and on her laptop are separate (localStorage is per device and per browser). There is no way to carry it across. | major |
| B6 | Safari deletes script-written storage for a site after seven days without a visit, unless the site was added to the Home Screen. A save code (export and import) is the safety net; asking for persistent storage helps where supported. | major |
| B7 | There is no screen that shows her statistics: one grey line at the bottom of the pause menu. | minor |

#### C. Performance and rendering

| # | Finding | Severity |
|---|---|---|
| C1 | Medium is over the 400k triangle budget (about 519k, of which about 80k is the shadow pass). | minor |
| C2 | No real-hardware fps measurement yet: every number comes from SwiftShader in CI. Auto quality covers this at runtime. | minor |
| C3 | Fallen lamp posts still cast shadows on Medium. | minor |

#### D. Feel and polish

| # | Finding | Severity |
|---|---|---|
| D1 | Photo mode keeps engine and radio audio playing over a frozen world. | minor |
| D2 | The photo camera can pass through walls. | minor |
| D3 | The map shows faint banding on hills. | minor |
| D4 | No minimap or compass while driving: the full map is one key away, which is fine on a laptop but a big detour on a phone. | minor |
| D5 | No light goals beyond chips and jumps (time trials, smash runs). | minor |

### Priorities

1. **Mobile playable** (A1 to A10): the user asked for it, and it is a blocker today.
2. **Statistics and progress saved** (B1 to B7): asked for, and cheap to do well.
3. Small polish that touches the same code: photo-mode audio (D1), fallen-lamp shadows (C3), map banding (D3).
4. Deferred, logged for later: minimap (D4), challenges (D5), photo camera collision (D2), Medium triangle budget and real-hardware profiling (C1, C2).

---

## Part 2: implementation brief

> You are continuing work on **Smal Joyride**, a Three.js and Rapier open-world sandbox in strict TypeScript with Vite, at `~/gullhaven-joyride`. It deploys to GitHub Pages from `main` through GitHub Actions, which runs typecheck, unit tests and Playwright before publishing. Read `CLAUDE.md`, `DECISIONS.md` and `README.md` first. Never use emojis anywhere. Never force-push `main`. Work independently; stop only for a login, a payment, or deleting something that is not yours. Log each judgement call in `DECISIONS.md`.
>
> **Goal 1: make it fully playable on a phone or tablet in landscape**, without changing anything for keyboard, mouse or gamepad players.
>
> 1. **Detect touch.** A device is a touch device when `(pointer: coarse)` matches or `navigator.maxTouchPoints > 0` and there is no fine pointer. `?touch=1` forces touch mode, for tests and for checking on a laptop. Show the touch controls on touch devices from the start; also show them the moment any `pointerType === 'touch'` event arrives, and hide them again when a key is pressed (a laptop with a touchscreen should keep both working). Put a `touch` class on `<body>` while the controls are shown so CSS can adapt.
> 2. **Touch input feeds `Input`, not the game.** Add to `src/core/input.ts`: an analog stick value, a set of touch-held actions (counted in `held()`, queued as presses on the down edge exactly like keys and pad buttons), and a look-drag accumulator. Nothing downstream (hero, vehicle, combat, feel) should need to know about touch.
> 3. **Controls overlay** (`src/ui/touch.ts`, plain DOM and CSS):
>    - Left 45% of the screen: a floating joystick that appears under the thumb. On foot it moves her, and pushing it to the rim sprints. In a vehicle it steers (horizontal only, so a wobbly thumb never brakes).
>    - Right of the screen: dragging anywhere that is not a button turns the camera, always on regardless of the Mouse look setting.
>    - Button clusters by mode. On foot: Jump (large), Shove, Shoot, Get in (glows when a vehicle is in reach), Dance. In a vehicle: Gas (large pedal), Brake (pedal), Drift (handbrake), Boost, Get out, Horn, Shoot.
>    - Top left: Menu, Map, Photo. Tapping the radio station under the speedometer changes station.
>    - Photo mode: the stick flies the camera, dragging looks, plus Up, Down, Zoom in, Zoom out, Hide, Save and Back buttons.
>    - Use Pointer Events with pointer capture and track every finger by `pointerId`, so thumbs on the stick, a pedal and the camera at once never steal from each other. Release everything on `pointercancel`, blur and when the page is hidden.
>    - Buttons are at least 56 px, labelled in words (no icons that need explaining, no emojis), respect `env(safe-area-inset-*)`, and show a pressed state.
> 4. **Responsive interface** for short screens (`max-height: 500px`) and for `body.touch`: smaller status block, speedometer moved clear of the pedals, toasts that wrap, key hints replaced by touch hints, prompts that name the on-screen button instead of a key, a title screen sized by height as well as width, a pause menu with large tap targets that scrolls. The map closes with a tap.
> 5. **Portrait:** on a touch device in portrait show a "Turn your phone sideways" card with a "Play upright anyway" button. Do not block play.
> 6. **Fullscreen and installability:** on a touch device the Play button requests fullscreen and a landscape orientation lock where the browser supports them (both fail quietly on iPhone). Add a web app manifest (`display: fullscreen`, `orientation: landscape`, PNG icons) and the Apple web-app meta tags and touch icon, so Add to Home Screen gives a full-screen app on iPhone. Add a Fullscreen toggle to the pause menu where the API exists.
> 7. **Viewport hygiene:** `maximum-scale=1, user-scalable=no` on the viewport meta, `-webkit-touch-callout: none`, `-webkit-tap-highlight-color: transparent`, suppress `gesturestart` and double-tap zoom.
> 8. **Mobile performance:** on touch devices Auto starts on Low and never climbs above Medium by itself; cap the pixel ratio at 1.25; drop the canvas CSS filter on Low; turn off renderer antialiasing on high-density touch screens. Keep Low under the laptop budget (200 draw calls, 400k triangles).
> 9. **Audio on iOS:** set `navigator.audioSession.type = 'playback'` where it exists; resume an interrupted or suspended AudioContext on the next touch while playing.
>
> **Goal 2: save her statistics and progress, robustly.**
>
> 1. **Schema v2** in `src/core/save.ts` with a `stats` block: time played, sessions, first and last played, distance driven and on foot, top speed, cars taken, carjacks, cars wrecked, big crashes, jumps landed, total airtime, people knocked out, shops robbed, shots fired, highest heat, times nicked, times knocked out, gulls clipped, lamps snapped, cash earned, cash lost, photos saved. Add `resume` (position, facing, time of day, the vehicle kind she was driving).
> 2. **Migration:** store v2 under a new key (`gullhaven-joyride/v2`). On load read v2; if absent, migrate v1 (keep all its fields, default the rest) and leave the v1 key untouched. Sanitise every field: finite numbers, clamped ranges, known enum values, unique integer chip ids. A corrupt save must load as defaults and never throw.
> 3. **Saving cadence:** autosave every 15 s while playing, and on `visibilitychange` to hidden, `pagehide` and `beforeunload`. Keep the existing event saves. Writes stay wrapped in try/catch.
> 4. **Stats tracking** (`src/core/stats.ts`): listen on the typed event bus for entries, carjacks, crimes, shots, heat, arrests, knockouts, money and stunts, and measure distance, top speed and play time per frame (ignore teleports, pauses, photo mode and the title screen). Add a `smash` event so gulls and lamps can be told apart.
> 5. **Resume:** when she presses Play, put her back at the nearest road to where she was, at the saved time of day, with the vehicle she was driving parked beside her. Heat always starts at zero. Skip resume if the saved spot is outside the world bounds.
> 6. **Progress screen** in the pause menu: every stat, formatted for a British reader (miles, mph, hours and minutes), plus golden chips and best jump.
> 7. **Carry progress between devices:** "Copy save code" (a versioned, checksummed base64 string) and "Load save code" (paste, validate, confirm, reload). Keep settings device-local when importing. Ask the browser for persistent storage after the first play.
>
> **Goal 3: small polish on the same code paths:** silence the world in photo mode, stop fallen lamps casting shadows, soften map hill banding, add Skip time to the pause menu for touch players.
>
> **Tests and acceptance.**
> - Unit (Vitest): v1 to v2 migration, sanitising garbage and hostile values, save code round trip and rejection of tampered codes, stats formatting.
> - E2E (Playwright, Chrome with touch emulation at an iPhone-sized landscape viewport, `hasTouch`, `isMobile`): title fits the screen; Play shows the touch controls; the joystick walks her; Get in enters a car; Gas drives it; Menu pauses and the Progress screen lists stats; the map opens and closes by tap; photo mode opens and exits by tap; portrait shows the rotate card; no console errors. Keyboard specs keep passing unchanged.
> - E2E: stats and position survive a reload; autosave fires on `visibilitychange`.
> - Typecheck clean, all unit tests pass, the full e2e suite passes, the build stays under 25 MB.
> - README documents touch controls, saving, save codes and Add to Home Screen; DECISIONS logs each judgement call; tag `m7-mobile`; push and confirm the deploy is live.

---

## Part 3: what was built

Everything in goals 1 and 2, and most of goal 3, shipped at tag `m7-mobile`. Each judgement call is in `DECISIONS.md`, entries 40 to 55. The README has the player-facing side in "Playing on a phone or tablet" and "Saving and progress".

| Finding | Outcome |
|---|---|
| A1, A2, A6 touch controls, camera, menus | `src/ui/touch.ts`: floating stick, camera drag, foot, vehicle and photo button sets, Menu, Map and Photo buttons. A tap closes the map. Buttons press virtual keys on `Input`, so nothing else changed. |
| A3, A4, A5 layout and prompts | Short-screen and `body.touch` styles; the title is sized by height too; prompts and hints name buttons on touch. |
| A7 portrait | Rotate card with "Play upright anyway". |
| A8 fullscreen and install | Fullscreen and a landscape lock on Play where supported, a manifest and icons, Apple web-app tags, and a Fullscreen toggle in the menu. |
| A9 mobile performance | Auto starts on Low on phones and stops at Medium; pixel ratio capped at 1.25; smaller shadow maps; 2x MSAA on the post target; no canvas CSS filter on phones. |
| A10 iOS audio and gestures | Playback audio session, resume on touch, no pinch, callout or tap highlight. |
| B1 to B4 stats, cadence, resume, migration | Save v2 under its own key with migration from v1, a sanitiser, about 25 stats from `src/core/stats.ts`, autosave every 15 s plus on hide and close, and resume at the nearest road with her car. |
| B5, B6 devices and Safari eviction | Save codes (copy and load, checksummed, settings stay local), a persistent-storage request, and Add to Home Screen advice in the README. |
| B7 stats screen | Progress screen in the pause menu, in miles and mph. |
| C3 fallen lamp shadows | Fixed: they follow the High-only rule. |
| D1 photo audio | Fixed: photo mode silences the world. On phones Save opens the share sheet. |
| D3 map banding | Fixed: the terrain is drawn as an image and smoothed. It is also faster, and fits short screens. |
| Skip time for touch | Added to the pause menu. |

Tests added: `tests/unit/save.test.ts` (migration, sanitising, save codes, stats and formatting), `tests/e2e/mobile.spec.ts` (an emulated iPhone in landscape with real multi-touch, plus portrait) and `tests/e2e/progress.spec.ts` (stats count, save on hide, resume after a reload, save code to a fresh device). CI now runs both new browser specs before every deploy.

Still open, in priority order:

1. **Check on real phones.** Every number so far comes from emulation and software rendering. Things to look for on an iPhone and an Android phone: frame rate on Low and Medium, thumb reach on the largest and smallest phones, and the share sheet in photo mode.
2. **Minimap or compass while driving (D4).** On a phone the full map is a button away, which is fine but slower than a glance.
3. **Light challenges (D5)**, such as time trials between landmarks and smash runs against the clock, with best times kept in the save.
4. **Photo camera collision (D2)** and **Medium's triangle budget (C1)**.

---

## Part 4: round two (minimap, challenges, loading, glitches)

Asked for: the minimap and challenges from the open list, plus attention to efficiency, loading times, glitches and anything unforeseen, and to keep evaluating and building on the game.

### What the measurements showed

Boot was profiled step by step (`tests/e2e/boot.spec.ts` prints the table; `window.__bootLog` has the same numbers in any browser).

| # | Finding | Severity | Outcome |
|---|---|---|---|
| E1 | The main bundle was 5.2 MB (1.9 MB gzipped), 4 MB of it the physics engine's WebAssembly inlined as base64 text, parsed before anything ran. | major | A build plugin loads the `.wasm` file Rapier already ships, preloaded in parallel. JavaScript is now 1 MB (270 kB gzipped); the wasm is 1.2 MB gzipped. Decision 56. |
| E2 | Streaming wasm compilation cost about 0.9 s on the main thread. | minor | Bytes instead of streaming: under 10 ms. Decision 57. |
| E3 | The first frame after the title froze for about 5 s, compiling every physically based material a second time for the post-processing target. | major | Everything compiles behind the loading bar for the right target, then one hidden frame. Ready to first frame went from 5.1 s to about 10 ms; Play appears sooner. Decision 58. |
| E4 | Auto quality on Low had nowhere to go when frames were still slow, and switching up mid-game recompiled every shader in a visible stall. | minor | A render scale on Low (down to 60%), and no switching up from Low while playing. Decision 59. |
| E5 | Every quality change flagged every material for recompiling, even when nothing shader-related changed. | minor | Only when shadows change. |
| E6 | A `beforeunload` listener kept the page out of the back-forward cache. | minor | Removed; `pagehide` and `visibilitychange` already save. Decision 60. |
| G1 | A resumed car could be dropped onto a car parked in the same spot, flinging both. | minor | It goes in the nearest clear spot along the road. (A first fix that simply skipped the car was caught by the progress test: after a short drive, the car she started from is usually parked right there.) |
| G2 | The map legend showed a stray dot before the key hint. | minor | Fixed. |
| G3 | Nothing handled a lost WebGL context, which phones cause routinely: the game would come back frozen or black. | major | Save and pause on loss, rebuild reflections and quality on restore, offer a reload if it never returns. `tests/e2e/context.spec.ts` loses and restores the context for real. Decision 69. |
| D4 | No minimap. | minor | Added (decision 66). |
| D5 | No light goals. | minor | Nine challenges (decisions 61 to 65, 67). |

Vehicle geometry turned out not to matter for boot (0.4 to 1.7 ms per car), and the city build itself is a small share; the big costs were the inlined wasm and the duplicated shader compiles.

### What was built

- **Minimap** (`src/ui/minimap.ts`): turns with the camera, shows police, challenge rings (pinned to the rim when off the edge), the next checkpoint or a waypoint, north and her arrow. It shares the town picture code with the map (`paintTown` in `src/ui/map.ts`), is painted in an idle moment after loading, redraws every other frame and never while hidden, and has a menu setting.
- **Challenges** (`src/challenges/`): four races built from junction names in the road layout, three smash sprees and two getaways. Start by stopping in a ring; a countdown holds a racing car on the line; the clock runs on physics time; medals pay once; bests and medals save and travel in save codes. A HUD panel shows the clock and medal targets, banners are medal-coloured, the map and minimap mark the starts, and the menu has a Challenges screen with Show the way, plus Give up while one runs. Medal times were calibrated with a bot that drives each race line.
- **Tests:** `tests/unit/challenges.test.ts` (medals, rewards, formatting, sanitising records, save codes, Progress rows), `tests/unit/quality.test.ts` (Auto's render scale and its rules), `tests/e2e/challenges.spec.ts` (a race started from its ring through every checkpoint to gold, paid once; a smash spree; a getaway; failing on foot; Give up; Show the way; the minimap and its setting; the map markers), `tests/e2e/context.spec.ts` (losing the graphics context, with and without it coming back) and `tests/e2e/boot.spec.ts` (boot steps and download sizes).

### Round three (straight after)

Built on round two and evaluated again:

| # | Finding | Severity | Outcome |
|---|---|---|---|
| G4 | A jump into the sea was scored, and paid, as a record: the "landing" was where the harbour master put the car back on the road. | major | A reset cancels the jump in progress. Decision 71. |
| D2 | The photo camera flew through walls. | minor | It slides along them. Decision 72; `tests/e2e/extras.spec.ts` flies it at the nearest wall. |
| R1 | The first challenge test used real-time limits, and CI's slow software renderer failed it, blocking that deploy. | minor | Game-time waits with generous limits. Decision 73. |
| R2 | The Low view from the pier measured 404.7k triangles after the rings went in (398k before), partly from ring slots drawn at zero size. | minor | Only rings in use are drawn: 400.0k on the next run, with every other Low view lower. Draw calls peak at 179, on High. |
| C | More to do. | minor | Jumpers Point, a stunt challenge scored in metres, calibrated with the bot (decision 70). |

### Round four

| # | Finding | Severity | Outcome |
|---|---|---|---|
| P1 | The minimap rebuilt the whole big-map state (sets and arrays) on every redraw and read its own width, forcing a layout, thirty times a second. Its town picture was laptop-sized on phones too. | minor | One reused object, cached icons, a ResizeObserver, and a picture sized to the screen. Decision 74. |
| G5 | A sea landing at Jumpers Point left the challenge running for its full 40 seconds. | minor | A reset of her car ends it at once. Decision 75; covered in `tests/e2e/challenges.spec.ts`. |
| P2 | Measured in a frozen frame: the trees were 37k of Medium's 82k-triangle shadow pass at the pier, all 140 drawn for the few near her, and the far ones cost full detail on screen. | minor | Near and far shapes and a shadow stand-in for trees and palms. Decision 76; `tests/unit/instancedLod.test.ts`. |
| P3 | Every wheel in town was drawn whichever way the camera faced, at 132 triangles a wheel (188 wheels, 25k triangles at the pier). | minor | Culled to the view, cheap beyond 40 m. Decision 77; `tests/unit/wheels.test.ts`. |
| G6 | On foot, a slow walk or a pause across a ring started its challenge, including Leg It's police chase. | minor | Stand still for 1.2 s to start; the countdown says how to back out. Decision 78; covered in `tests/e2e/challenges.spec.ts`. |
| R3 | The gull drive-through test failed once in a full local run (no gull clipped) and passed four times alone: it picked its flock by which gulls were still perched, so the run-up changed between runs. | minor | It always uses the same flock on the front. |
| G7 | A zoomed photo could show the far shapes: trees split round her, not round the photo camera 80 m away, and no detail distance knew about zoom. | minor | Distances from the camera, scaled by its zoom. Decision 81; `tests/unit/lod.test.ts`. |
| C1 | The render budget again. | minor | After decisions 76 and 77: Low 352k triangles at worst (was 400k), Medium 435k (was 511k), High 483k (was 583k). The rest of Medium's excess was mostly people, so decision 80 gives distant people a body of about 800 triangles instead of 2,100: Low 338k, Medium 418k, High 437k, draw calls at most 175. `tests/unit/characters.test.ts` checks the far body fits the same skeleton. |

### Round five (the cover and more challenges)

| # | Finding | Severity | Outcome |
|---|---|---|---|
| C2 | Ten challenges, four kinds: everything was a drive, a smash or a chase. | minor | Four more, three of them new kinds: Midnight Run, Pier Sprint on foot, Sideways (drifting) and Big Air. Decision 83; `tests/e2e/challenges.spec.ts` and `tests/unit/challenges.test.ts`. |
| G8 | The first drift ring sat by the yard's kicker ramp, whose sheer back face stopped the test car dead on its first spin. | minor | Moved to the clear south end of the yard; a test keeps every pair of rings at least 20 m apart. |
| D3 | Drifting cannot be judged by the physics' own sliding flag: it drops out a moment into a held slide, and grip cornering already reaches 6 degrees of slip. | minor | Scored on slip angle (over 7 degrees) and speed, measured with a headless test driver in four cars. Decision 83. |
| R4 | A test run killed mid-way left its preview server running, and every later run reused that server's stale build without saying so. | minor | Noted here: if `lsof -iTCP:4173` shows a server you did not start, stop it before testing. |
| C3 | Every challenge set the route for her; none asked her to plan one. | minor | Beacon Hunt: eight beacons in any order, on foot or on wheels. Decision 84; covered by the same tests. |
| M1 | On a phone, tapping a button twice quickly zoomed the page in (reported from real play). iPhone Safari ignores the viewport's no-zoom settings and still double-tap zooms in scrolling panels. | major | The second tap's touchend is cancelled (always on the touch pad) and its click sent by hand; buttons get `touch-action: manipulation`; text boxes are 16 px. Decision 85; `tests/e2e/mobile.spec.ts`. |
| X1 | A printable cover was asked for. | - | `docs/cover`: an A4 front and a DVD insert, every panel staged in the game. Decision 82. |

### Round six (shops, explosives, the chip hunt)

| # | Finding | Severity | Outcome |
|---|---|---|---|
| S1 | Money had nothing to buy: cash piled up from medals and robberies with no use. | major | Three shops with guns, explosives, armour, outfits, cars and upgrades. Decisions 86 to 88; `tests/unit/shop.test.ts` and `tests/e2e/shop.spec.ts`. |
| S2 | Bullets passed straight through cars and props: the hit ray's collision groups did not match theirs, so shooting a car never damaged it. Found when the first rocket flew through its target. | major | Fixed; decision 89; `tests/unit/physicsGroups.test.ts`. |
| S3 | A rocket fired from a moving car started at 46 m/s from standing, so a fast car could catch it up. | minor | Rockets keep the car's speed. |
| C4 | The chip hunt from round five's open list. | minor | Golden Chip Hunt; decision 90; covered in `tests/e2e/challenges.spec.ts`. |
| C5 | Asked for more challenges. Every kind so far was about driving well or getting away; nothing used the new guns, top speed or the police as a test of nerve. | minor | Speed Trap, Wrecking Crew, Hold Out and Headland Charge (20 in all). Decision 92; `tests/e2e/challenges.spec.ts` and `tests/unit/challenges.test.ts`. |

### Round seven (boats and a helicopter)

| # | Finding | Severity | Outcome |
|---|---|---|---|
| V1 | Asked for boats, then planes and helicopters. The sea was only scenery. | major | Three speedboats and a helicopter, sharing the car's body and controls. Decisions 93 and 94; `tests/unit/craft.test.ts` and `tests/e2e/craft.spec.ts`. Planes come with the bigger map. |
| V2 | A helicopter or a boat would have broken challenges (a race checkpoint from the air), stunts (every flight a record jump), resets (a boat put back on a road) and resume (a boat parked on a road after a reload). | major | Each one guarded and tested. Decision 94. |

### Round eight (a bigger map and a plane)

| # | Finding | Severity | Outcome |
|---|---|---|---|
| B1 | Asked for a bigger map. The town was the whole map, boxed in by the sea and the north ridge, and the heightfield could only be square. | major | A rectangular heightfield with the Downs over the ridge, reached through the Notch, and an island coastline all round. Decision 95; the heightfield-matches-terrain test now samples the whole rectangle. |
| B2 | Asked for planes. | major | The Puffin and an airfield. Decisions 96 and 99; `tests/unit/craft.test.ts` and `tests/e2e/craft.spec.ts`. |
| B3 | The plane would not move: its hull's low friction was averaged with the runway's, so it scraped along at 3 m/s at full throttle; and the body's damping held its cruise to 31 m/s instead of 42. | major | The lower friction wins for the plane, and its damping is off. Found by the new headless tests. |
| B4 | A wrecked helicopter, a sunk plane or a beached boat stayed lost all session; an aircraft could fly into the invisible wall at the edge of the map. | minor | Lost craft go home when she is away; aircraft turn back by themselves. Decisions 97 and 98. |
| B5 | The block filler put houses on the ridge's crest once the Notch road came near it, and the old hidden slab behind the ridge would have buried the Downs. | minor | No blocks past the foot of the ridge; the slab is gone. |
| B6 | The key bar at the bottom of the screen showed car keys (handbrake, boost) in the helicopter and the plane. | minor | It shows climb, dive and turn in an aircraft. |
| B7 | In the browser the plane bounced off a seam in the runway on its take-off roll and then floated down the runway half a metre up, counted as flying. | major | Flying starts only on Space at take-off speed; the heightfield's internal-edge fix is on. Decision 96; a unit test kicks it on the roll. |
| B8 | The render budget with the bigger island. | minor | Low at worst 146 draw calls and 391k triangles, inside the budget with little room; High 231 and 528k. Decision 100. Then far terrain chunks draw a quarter of the triangles (decision 103): Low's worst is now 349k. |
| B9 | The town map shrank to fit the whole island, and there was no way to zoom in. | minor | Wheel, drag, pinch, keys and buttons (decision 101). |
| B10 | Nothing to do in the air but fly about. | minor | Two flying courses, Sky Rings and Island Hop (decision 102). |

### Round nine (a parachute and a skydive)

| # | Finding | Severity | Outcome |
|---|---|---|---|
| P1 | Jumping out of an aircraft high up started the car's dive roll: four seconds of rag doll, then she stood up in mid-air and fell like a stone. | major | She drops clear and can open a parachute (decision 104); `tests/e2e/chute.spec.ts`. |
| P2 | Nothing to aim the parachute at. | minor | Drop Zone, a skydive onto a target on the Downs (decision 105); covered in `tests/e2e/challenges.spec.ts` and the unit tests. |
| P3 | While gliding, the camera looked level, so the ground she was landing on was off the bottom of the screen. | minor | It tilts down as it pulls back. |
| P4 | Nothing exercised boats, aircraft and the parachute together at random. | minor | A chaos test (decision 107): 20 random rounds, no errors, nothing NaN, never under the ground, 8 MB memory growth. |
| P5 | Medium, the laptop default, drew up to 225 calls at the pier. | minor | Bigger road tiles and far cars not drawn (decision 106): Medium 191 at worst, Low 123. |

### Round ten (the coach, levels, Highwater, the ship and the strays)

| # | Finding | Severity | Outcome |
|---|---|---|---|
| T1 | Nothing told a stuck player what to press. | major | The coach (decision 110) watches for a player who is struggling and shows the one control they need. |
| T2 | No sense of progress beyond cash. | major | Fifty levels in ten ranks with XP for everything (decision 111). |
| T3 | The map was full. | major | Highwater, the High Bridge and Camp Kittiwake (decisions 112 to 115). |
| T4 | Nothing big to climb about on. | minor | The Big Biscuit and Box Hopper (decisions 116 and 117). |
| T5 | The streets had people and gulls but no animals. | minor | Twenty-five strays to pet and befriend (decision 118). |
| T6 | With Highwater in, Low drew up to 422k triangles from the old town, over the 400k budget, and Medium drew up to 218 calls at the pier, over 200. Most of it was ground past the fog. | major | Roads wholly past the fog are not drawn, and far ground is drawn four and sixteen chunks to a call (decision 119): Low 116 calls and 379k triangles at worst, Medium 184 calls. Leaving out the far ground as well was tried and dropped, because at night Highwater's lit towers then stood on open water. |
| T7 | A petted dog stood inside her legs, because a stray's position is its back feet. | minor | A dog faces her just out of reach of her feet and a cat stands side-on across her; a unit test holds both. |
| T8 | The browser tests outgrew the 50-minute CI job, so a run was cut off before it could deploy. | major | Three Playwright shards side by side (decision 120). |

### Round eleven (a bigger map and the zoo)

Asked for the whole map bigger and more detailed, with a massive zoo full of animals. What was built:

- **A new island and two bridges** (decisions 122 and 123): the map runs 118 m further south. The Harbour Bridge, a steel arch, leaves the docks' quay, and the Zoo Bridge, a truss, leaves Highwater's waterfront. Not one house in town moved: a dump of all 620 lots matched before and after.
- **Wildacre Zoo** (decision 124): a main gate, a plaza with a fountain, a shop, a cafe and a car park, seven walks and twenty-five pens, each with its own ground, fence, pools, rocks, decks, trees and a board with a fact. There are an elephant house, a reptile house, a farm barn, an aviary dome, keepers' huts and stands by the sea lions.
- **About 250 animals of 34 kinds** (decision 125), each kind with its own build, gait and day: herds, swimmers, climbers, flyers, young with their mothers, and their own turns (trumpeting, roaring, chest drumming, sprinting, howling, yawning).
- **The Safari Plains** (decision 126): drive through the herds. They step off the trail for a car, and the big ones are solid. Gunfire sends everything running, and nothing is ever hurt.
- **Calls and the map** (decision 127): ten synthesised animal calls, and the pens painted on both maps.
- **The render budget** (decision 127): bins, barrels and lamp posts lost a few sides each, which saves about 15k triangles in every view. With the zoo in, Low stays under 400k everywhere measured.

### Round twelve (more detail: Hollin Farm)

The Downs were the emptiest part of the map: grass between the runway and the ring road. Decision 128 puts Hollin Farm there. It has a patchwork of fields behind dry-stone walls, sheep, pigs, hens and ducks, horses, and cows (two new kinds for the animal system), a wheat field to drive through, a hay meadow with round bales to bowl over, a farmyard with a farmhouse, two barns, a stable block and a silo, and wind turbines turning on the ridge behind. The Drop Zone's target moved to open grass beside it. Low stays under 400k triangles at every spot on the Downs.

### Round thirteen (the beach, bunting and boats)

Smaller touches round the old town, from decision 129. The beach has parasols, towels, deckchairs and beach balls, and all but the towels go flying when she drives through. Bunting hangs along the promenade, and fishing boats lie moored in the harbour. The new props pushed Medium just over 200 draw calls in town. A count of one frame's draw calls found the farm and the zoo being drawn from the town in the band between the fog's far edge and the camera's reach, where everything is fog-coloured. With those skipped, and the grade folded into the output pass, Medium is under 200 at the pier, the front, the beach and the spawn.

### Still open, in priority order

1. **Check on real phones** (still the biggest unknown): frame rate on Low and Medium, thumb reach, the share sheet, and now the minimap's cost on a slow phone. The first real report (M1, double-tap zoom) is fixed; confirm it on the phone it came from.
2. **Medium's triangle budget (C1)**: about 480k at its worst view now that Highwater, the ship and the strays are in (418k before them; 511k at first), from its denser crowd and longer draw distance. Low, the tier the budget is held on, is at 379k. The next step should come from a real phone or laptop profile rather than from the triangle count.
3. **Watch the new medals in real play.** Drift, big air, speed trap, wrecking and hold-out medals came from test drivers or estimates; if real runs land far from them, move them.
4. **Watch the shop prices in real play.** Everything in the shops costs about $87,000 together. If the Rocket Launcher still feels out of reach after a few evenings, lower prices or raise what robberies pay.
5. ~~Zoom and pan on the town map.~~ Done (decision 101): wheel, drag, pinch, keys and buttons.
6. ~~Medium's draw calls.~~ Done (decision 106): 191 at worst. The rest of this item is kept for the record: Up to 225 at the pier (175 before the shops, the boats and the Downs), against the laptop budget of 200 that Low keeps (143 there). The extra calls are the busier town's vehicles and markers rather than the airfield, whose pieces are batched. If Medium is to fit too, the next step is instancing the boats' and aircraft's separate rotor and hull meshes, or fewer parked vehicles on Medium.
7. **Watch the flying-course medals in real play** (decision 102): they come from straight-line speeds, not a test pilot.
8. **Watch the strays in real play** (decision 118): whether 25 is enough to find them without looking, and whether a cat that runs from a sprint is charming or annoying.

### What to add next

The brief puts driving feel first, then never breaking, looking good, toys everywhere and more content. Most of what has been asked for lately is toys and content. These are the additions with the most play in them for the work, in order:

1. **Ghost cars in the races.** Her best run at each race replays as a see-through car beside her next time. Beating your own ghost is the strongest pull back to a race, and it needs no new world: record her position ten times a second and play it back. It rewards the driving, which is what the game does best.
2. **Rain.** A shower now and then: wet roads with less grip and longer slides, puddles that splash, spray from the wheels, streaks on the camera and a darker sky. It changes how familiar roads drive and makes the town look new. Grip is a single number in the tuning, so the handling change is safe to try.
3. **Daily tasks for XP.** Three small tasks a day, picked from what the town already has (pet a stray at the docks, a 40 m jump, land on the Big Biscuit from the Puffin), each worth a good lump of XP. It gives the levels something to aim at every time the game is opened, which is how the big shooters keep their levels interesting.
4. **The dock cranes as a toy.** Climb into a crane cab and drive the spreader along the boom to pick up a container or a car and drop it anywhere, including onto the Big Biscuit or into the sea. The cranes stand beside the ship, so they give another reason to go there.
5. **Fairground rides.** Ride the Big Wheel (sit in a gondola for a slow loop and a view of both towns), and a dodgem track on the front with bumper cars that push each other about.
6. **New Year fireworks.** At midnight game time, and all night on 31 December, fireworks go up over the harbour from the end of the pier. It looks spectacular for little cost, since the effects system already does sparks and smoke.
7. **Keep the cars she steals, and a respray to lose heat.** Her garage only holds cars bought at Gullhaven Motors. Let her drive any stolen car in to keep it for a fee, and add a paint booth to drive through, which changes its colour and takes a star of heat off. It makes a good find on the street worth keeping, and gives a chase another way to end.
8. **Bigger police chases.** At four and five stars, a police helicopter with a searchlight and roadblocks across the main roads. The heat system has five levels, but the top two feel much like the third.
9. **Take a stray home.** One befriended stray (any of the 25) can come and live with her as a second companion beside Biscuit, and befriending all 25 unlocks a cat-and-dog outfit at Sandy Bottoms.
10. **Try it on the real laptop and phone.** Every number above still comes from software rendering in CI. Playing it once on the machines it is for would show whether Auto picks the right setting and whether the controls reach the thumbs, more than any measurement here.

The zoo, the farm and the touches round town (things on the beach, bunting, boats in the harbour) are done (decisions 122 to 129).

Smaller ideas for later: a tram across the High Bridge between the old town and downtown, a photo mode challenge (find and frame five sights), and a fishing spot at the end of the pier.

Things deliberately left out: missions with stories (the brief rules them out), online play (it needs a server and accounts), and anything that copies a real game's look or names.
