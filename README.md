# bumper-derby
Bumper Derby car game, running in the browser (TypeScript + Vite + Canvas 2D).

## Getting started
```sh
npm install
npm run dev        # dev server with hot reload, http://localhost:5173
npm run dev:lan    # same, reachable from phones/tablets on the local network
npm run dev:lan:https  # same over HTTPS (self-signed, accept the browser warning) – for tilt
npm run typecheck  # type check only
npm run build      # type check + production build into dist/
npm test           # run the tests once (npm run test:watch to keep running)
```

Tests (`test/`) run the simulation in Node with Vitest, using the real tile art for the
on/off-road masks: track parsing, centerline maths, physics (walls, bumps, determinism)
and the AI completing laps.

Drive with the arrow keys or WASD. Press G to toggle the debug overlay
(centerline, on/off-road marker).

On phones/tablets (`npm run dev:lan`, then open the printed Network URL): steer with the
buttons bottom-left, brake/gas bottom-right; the first tap goes fullscreen. The whole left
half of the screen steers and the right half is the pedals, so thumbs don't have to hit the
buttons exactly. Tilt steering (button top-right) needs HTTPS or localhost, so it is hidden
on the plain-HTTP LAN dev server; use `npm run dev:lan:https` to try it.

The build uses relative asset paths, so `dist/` can be served from any directory.

## Layout
- `src/sim/` – pure game simulation (no DOM). Fixed timestep, driven only by `DriverInput`s,
  so it can later run in lockstep across peers.
- `src/tracks/` – track layouts as ASCII art (format described in `src/sim/track.ts`).
- `src/input/` – turns keyboard, touch buttons and device tilt into `DriverInput`; mobile page setup.
- `src/render/` – sprite atlas, tile map, camera and HUD drawing.
- `src/main.ts` – game loop wiring it together.
- `public/assets/` – art.

## Tracks
One character per road cell; each cell is `ROAD_WIDTH` × `ROAD_WIDTH` tiles:
```
.#########......
.#.......#......
.#.......####...
.####>#######...
```
`#` is road, `> < ^ v` is the start/finish line in race direction, anything else is grass.
The road must be a single loop, with grass between parallel sections.

## Credits
Game art by [Kenney](https://www.kenney.nl) (Racing Pack, CC0).
