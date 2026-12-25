# The printed cover

A game-box cover for Smal Joyride, in the style of a big open-world crime
game's comic-panel box art, but entirely invented: the title lettering, the
sticker and the layout are its own, and every picture is a scene staged in
the real game.

| File | What it is | How to print it |
| --- | --- | --- |
| `smal-joyride-cover-a4.pdf` | The front, A4 portrait | A4, **Actual size** (not "Fit"). The white edge is part of the design, so any printer's margin is fine. |
| `smal-joyride-dvd-insert.pdf` | Back, spine and front for a standard DVD case (273 x 183 mm), on A4 landscape | A4 landscape, **Actual size**. Cut along the outer crop marks; the inner marks are the spine folds. It slides under the clear sleeve of a DVD case. |
| `smal-joyride-cover-a4.jpg`, `smal-joyride-dvd-insert.jpg` | The same at 300 dpi | For a photo shop or for sharing. |

Thick matt or photo paper (160 to 250 gsm) looks best.

## Making it again

- `cover.html` is the layout: open it in a browser for the A4 front, or
  `cover.html#insert` for the DVD insert.
- `node docs/cover/render.mjs` prints both to PDF and JPEG (it uses the same
  Chrome as the browser tests).
- The pictures in `shots/` come from the game itself:
  `COVER=1 npx playwright test cover` builds the game, stages each scene
  (time of day, cars, her pose, the camera) at High quality and saves it.
  `ONLY=hero,smash` reshoots some of them; `POSE=cheer,point` tries her poses
  side by side.
- The fonts are Anton and Oswald (SIL Open Font License, copies in `fonts/`).
  The QR code points at the live game.
