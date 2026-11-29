# TODO

Each item is self-contained: pick one, work on it, tick it off. Roughly in suggested order.
Goal: a fun arcade bumper/kart game (not a sim), later multiplayer with each player on
their own device over the local network.

---

## 1. ~~Skid and slowdown after a car bump~~ ✅ done
**Why:** bumps should feel like they matter, not just push cars apart.
**Where:** `src/sim/collisions.ts` (`collidePair`), `src/sim/car.ts` (`grip`), `src/sim/types.ts` (`CarState`).
**How:** add a `skid` timer (seconds) to `CarState`; a hit sets it based on impulse strength.
While `skid > 0`, scale grip down (e.g. ×0.25) and cap speed lower. The same grip modifier
is reused by oil later (item 6).
**Done when:** a hard hit makes the car visibly slide for ~0.5–1 s; test in `test/physics.test.ts`.

## 2. ~~Touch controls and phone/tablet page setup~~ ✅ done
**Why:** players will mostly be on phones/pads.
**Where:** new `src/input/touch.ts`, `src/main.ts`, `index.html`.
**How:** on-screen buttons (left/right on one side, gas/brake on the other) producing a
`DriverInput`; optionally tilt steering (DeviceOrientation, needs a permission tap on iOS)
giving an analog `steer`. Page: landscape hint in portrait, fullscreen on first tap, no
scroll/pinch-zoom (`touch-action: none`, viewport meta), prevent the context menu.
**Done when:** playable on a phone via `npm run dev:lan`.

## 3. ~~Race flow: countdown, laps, finish, positions~~ ✅ done
**Why:** right now laps just keep counting.
**Where:** `src/sim/game.ts` (race phase in `GameState`), `src/render/renderer.ts` (HUD).
**How:** phases `countdown → racing → finished`, all in the sim (tick based, deterministic).
Countdown 3-2-1 with a jump-start penalty (the pygame prototype had a 1 s freeze).
Race length N laps; positions from `progress`; per-car finish tick; results screen and
restart key.
**Done when:** a race starts, ends after N laps and shows positions; tests for ordering.

## 4. ~~Tracks: smaller layouts, more tracks, selection~~ ✅ done
**Why:** TRACK_1 is long (~45 s/lap); variety is fun.
**Where:** `src/tracks/tracks.ts`, `src/main.ts`.
**How:** add 2–3 tracks (tighter, more bends, a hairpin pair) to `TRACKS`; the start menu
already has a track picker. Consider dirt/sand surfaces (`roadFrame(tile, 'dirt')`) per track.
**Done when:** several tracks selectable, each passing a parse test.

## 5. ~~Bump effects: feedback that makes hits fun~~ ✅ done (synthesized sounds for bumps, skids, engine and countdown; real samples could replace them later)
**Why:** game feel.
**Where:** `src/render/` (new `effects.ts`), maybe sim events.
**How:** sim records collision events per tick (position, strength); renderer shows sparks /
"BONK" stars, small camera shake for the local car, skid marks while sliding.
Sound later (Web Audio, needs a user gesture to start).
**Done when:** hits are clearly visible and felt.

## 6. Hazards and items (oil spill, boost, bump mode, ...)
**Why:** Mario Kart-style chaos. Normal bumps are deliberately soft (item 1); the wild
effects come from extras.
**Where:** new `src/sim/items.ts`, `GameState`, renderer.
**How:** ~~item boxes~~ ✅ done: two rows of 4 "?" boxes across the road (at 30 % and 70 % of a lap,
`ITEMS.box*`); driving through one with an empty slot gives bump or boost from the seeded PRNG
(`sim/random.ts`, seed per race in `RaceOptions.seed`); a full slot keeps its item but the box
still breaks; boxes are back after 4 s. Pickup chime for the local car. Randomness must come from a seeded PRNG in `GameState` (never `Math.random`) to stay
deterministic. Effects are per-car timers in `CarState`, like `skid`, read by `stepCar` /
`gripFactor` / `collidePair`. Ideas:
- ~~**Boost:**~~ ✅ done: 3 charges, 1.5 s each of up to 560 px/s (`CAR.boost*`), on or off the
  road, driving the car even without throttle (brakes still work, a skid still caps it). Blue
  exhaust flame. AI boosts on long straights (`aiWantsBoost`).
- ~~**Bump mode:**~~ ✅ done (`src/sim/items.ts`): 3 charges per race for now, each active
  for 3 s or until its first real hit (so no ramming into a heap of cars; two cars in bump mode
  both get knocked about), fired with Space / the 💥 touch button (`DriverInput.bump`); hits make the other car skid ≥ 0.6 s with a
  spin kick of 3 and a 220 px/s-per-second-of-skid shove (`BUMP.powered*`). AI fires when it is
  closing in on a car right in front.
  Cars hold one item kind at a time with N charges (`CarState.item`/`charges`, `giveItem`
  refuses while one is held); the HUD item slot (top centre) and the touch item button show it.
- ~~**Oil and sand drops:**~~ ✅ done: 🛢️ oil and a sand heap from item boxes, 3 charges each; a
  press drops a patch behind the car (`dropPatch`, at least `ITEMS.dropGap` apart). A patch works
  once: the first car into it gets the effect and the patch is gone; unhit it dries up after
  30 s (about a lap, so it can catch you next time round), and at most 12 lie on the track (the
  oldest goes). The dropper is safe from its own patch for 1.5 s. Oil: 1.2 s skid plus a spin kick
  to a random side, harder the faster you go; sand: 1.2 s bogged down to 45 % of top speed with
  hard drag (boost included). "SLICK!" / "SCRUNCH!" pops, splashes, sand dust while bogged down,
  sounds. AI drops one in front of a car following it (`aiWantsDrop`) and steers round patches
  it spots ahead in its lane (`aiLane`, `AiProfile.patchSight`; too close it can't dodge).
- **Contact charges (spark, reverse, slow):** not shots or shields. Firing one arms your car for ~3 s
  (visible glow/crackle); the first car you touch, or that touches you, gets the effect and the
  charge is used up, so one charge can't take out a heap of cars. Two armed cars touching:
  both get the other's effect and both charges are used. Works both as attack (ram someone)
  and defence (arm it when someone is closing in), like bump mode. A per-car timer in
  `CarState`, applied in `collidePair`; AI fires when a car is close in front or behind.
  - ~~**Electric spark:**~~ ✅ done: ⚡ from item boxes, 3 charges, each armed for 3 s
    (`ITEMS.spark*`) with a yellow crackle; any touch, however soft, shocks the other car with
    2 s of random steering jerks from the PRNG (`shockSteering`, `ITEMS.shock*`), blue bolts,
    "ZAP!" pop and buzz. AI arms it when a car is closing in right in front or behind (`aiWantsSpark`).
  - ~~**Reverse:**~~ ✅ done: steering-wheel-in-circular-arrows icon from item boxes, 3 charges,
    each armed for 3 s (`ITEMS.reverse*`) with purple arrows spinning round the car; the touched car
    gets 3 s of left/right swapped (`reversedSteering`, flipped in the sim for every car), the icon
    wobbling over it, "LEFT ⇄ RIGHT" in the HUD, "SWAP!" pop and a slide-whistle. The AI knows and
    steers the other way, but pays with 60 % pace and wobbly steering (`AI_REVERSED_*`); it arms
    reverse like spark (`aiWantsCharge`).
  - ~~**Slow:**~~ ✅ done: 🐌 from item boxes, 3 charges, each armed for 3 s (`ITEMS.slow*`) with
    green goo blobs oozing round the car; the touched car can't go faster than 30 % of top speed
    (boost included) for 3 s (`ITEMS.slowed*`, capped in `stepCar`), a snail creeping over it,
    "SLOWED" in the HUD, "GLOOP!" pop with goo drops and a tape-stop sound. AI arms it like the others.
**Done when:** ~~at least oil and boost work for player and AI~~ ✅; the others as follow-ups.

## 7. ~~AI personality: bumping, overtaking, difficulty~~ ✅ done
**Where:** `src/ai/driver.ts`.
**How:** ~~detect a car ahead in the same lane → switch lane or ram it (aggressive profile);
difficulty presets via `pace`; avoid oil.~~ ✅ done: `aiLane` picks the lane each tick. A slower car
ahead in its lane (`AI_TRAFFIC_*`) is passed on the side with room, or rammed by profiles with
`aggression >= AI_RAM_AGGRESSION` and by any AI holding bump mode or a contact charge. "AI skill"
in the menu (easy/normal/hard, `withDifficulty`) scales pace and how far ahead patches are spotted.

## 8. ~~Smooth rendering between ticks~~ ✅ done (`src/render/interpolate.ts`)
**Why:** sim runs at 60 Hz; 120 Hz screens (iPad Pro, many phones) show judder.
**Where:** `src/main.ts`, `src/render/renderer.ts`.
**How:** keep the previous tick's car poses and draw interpolated by `accumulator / TICK_DT`.
**Done when:** smooth on a 120 Hz display.

## 9. ~~Car selection~~ ✅ done (all 25 small Kenney cars; AI cars avoid the player's colour, `aiLooks` in `src/render/cars.ts`)
**Why:** players want their own car; also a step towards the multiplayer lobby (car colour per player).
**Where:** `src/ui/menu.ts`, `src/ui/settings.ts`, `src/render/cars.ts` (`PLAYER_LOOK`, `AI_LOOKS`).
**How:** a car picker in the start menu (◀/▶ with a sprite preview, like the track picker) over
the Kenney colours/body shapes; saved with the other settings. The AI cars are then picked from
the remaining looks so no one shares the player's car. Purely visual, the sim is untouched.
Keep the picking/AI-look logic in pure functions with tests.
**Done when:** the chosen car is driven in the race, no AI car looks the same, the choice is remembered.

## 10. ~~HUD polish~~ ✅ done
**Where:** `src/render/renderer.ts`, `src/render/hud.ts`.
**How:** ~~position (1st/2nd...), lap x/N, lap times, small minimap of the centerline with car
dots, nicer font/styling. Remove the debug fps line from the default view.~~ ✅ done: top-left
panel with big position, lap x/N, race/lap/best times (the last lap stays up 3 s after the line,
green when it's a new best; laps recorded in the sim as `CarState.lapTicks`); minimap top
right with a dot per car in its paint colour, yours ringed in white; speed and fps only in debug
(toggle with G, or tap the minimap on phones).
- ~~**Touch controls:**~~ ✅ done: a steering wheel (its halves are left/right) that turns with the
  actual steering, keys and tilt included (`wheelTurn`); gas pedal hinged at the floor, brake hanging
  from above, both tipping away while held.

## 11. ~~Rounder outer corners (optional, visual)~~ ✅ done (`arc*` tile shapes: the outside of every bend is Kenney's large 2×2 curve, for asphalt, dirt and sand; the drivable area follows the arc)
**Where:** `src/sim/track.ts` (`tileShape`), `src/render/tiles.ts`.
**How:** Kenney has large 2×2 curve pieces (frames around 08–11, 62–65); use them for the
outer corner block when `ROAD_WIDTH >= 2`. Masks follow automatically from the art.

## 12. Multiplayer groundwork
**Why:** the end goal; uses the existing peer communication code (kept elsewhere).
**How:** decide model first:
- *Host-authoritative:* one device runs the sim, others send inputs and render received
  state (simplest, tolerant of float differences between browsers).
- *Lockstep:* every device runs the sim from shared inputs (less bandwidth, but
  `Math.sin/cos/atan2` may differ across browsers, so needs a periodic state sync as safety net).
Define message types (`DriverInput` per tick, state snapshots), lobby (names, car colours),
and plug in the comms code.
**Done when:** two devices race each other on the LAN.

## 13. Deploy / run without the dev server
**How:** `npm run build` → static files in `dist/`; serve on the LAN (e.g. `npx vite preview --host`)
or host somewhere static. Add a short section to the README.

## Later / ideas
- Track editor (in-game) or Tiled map import.
- Bumper arena mode (no laps, last car on the track wins, with open edges).
- Decide per track: kerbs as walls (current) vs. drivable grass.
