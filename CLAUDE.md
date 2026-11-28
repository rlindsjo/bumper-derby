# Bumper Derby – notes for Claude

Arcade bumper/kart game in the browser: TypeScript + Vite + Canvas 2D, no game engine.
Open tasks are in `TODO.md`; work on one item at a time.

## Commands
- `npm run dev` / `npm run dev:lan` (reachable from phones) – dev server
- `npm test` – Vitest, runs the simulation in Node
- `npm run build` – type check + production build

Run `npm test` and `npm run build` before considering a change done.

## Architecture rules
- `src/sim/` is pure and deterministic: no DOM, no `Math.random`, no wall-clock time.
  It advances in fixed ticks (`TICK_RATE`) driven only by per-car `DriverInput`.
  This is what later multiplayer depends on.
- `src/ai/` is a pure function of track + car state (no hidden state).
- `src/render/`, `src/input/` and `src/ui/` (start menu) may use the DOM; the sim never imports from them.
- Tracks are ASCII art (`src/tracks/`), auto-tiled into Kenney tiles at native 128 px;
  road width comes from `ROAD_WIDTH` tiles per cell, never from scaling the art.
- Tuning lives in constants (`CAR` in `src/sim/car.ts`, `BUMP` in `src/sim/collisions.ts`).

## Conventions
- Dependencies pinned to exact versions.
- Small, logical commits.
- The project must not depend on any IDE (`.idea/` etc. are ignored).
- Logic should be covered by tests: every change to `src/sim/`, `src/ai/` or track
  parsing comes with tests in the same commit (bug fixes get a regression test).
  For render/input code, move non-trivial logic into pure functions and test those.
