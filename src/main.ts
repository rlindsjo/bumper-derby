import { AI_PROFILES, aiRaceInput, withDifficulty, type AiProfile } from './ai/driver';
import { ARROWS, Keyboard, WASD } from './input/keyboard';
import { mergeInputs } from './input/merge';
import { setUpMobilePage } from './input/page';
import { Tilt, tiltDebugLines } from './input/tilt';
import { TouchControls } from './input/touch';
import { loadAtlas } from './render/atlas';
import { Camera } from './render/camera';
import { CAR_CHOICES, MAX_AI_CARS, aiLooks, drawCarPreview, playerLook, type CarLook } from './render/cars';
import { hapticMs } from './render/effects';
import { inBox } from './render/minimap';
import { interpolateCars, poses, type Pose } from './render/interpolate';
import { itemSlot, localPickup } from './render/items';
import { Renderer, showResults } from './render/renderer';
import { Sound, countdownCue, engineTone, skidLevel } from './render/sound';
import { buildSurfaceMasks } from './render/tiles';
import { TICK_DT, createGame, stepGame } from './sim/game';
import { parseTrack } from './sim/track';
import type { Track } from './sim/track';
import { forwardSpeed, type DriverInput, type GameState } from './sim/types';
import { TRACKS } from './tracks/tracks';
import { Menu } from './ui/menu';
import { parseSettings, type Settings, type SettingsLimits } from './ui/settings';

const ASSETS = `${import.meta.env.BASE_URL}assets/`;
const PLAYER = 'player1';
/** Computer-driven cars and their personalities; profiles repeat if there are fewer. */
const AI_CARS: ReadonlyMap<string, AiProfile> = new Map(
  Array.from({ length: MAX_AI_CARS }, (_, i) => [`ai${i + 1}`, AI_PROFILES[i % AI_PROFILES.length]!]),
);
/** Drives the player's car once it has crossed the finish line. */
const AUTOPILOT = AI_PROFILES[2]!;
const SETTINGS_KEY = 'bumper-derby.settings';
const LIMITS: SettingsLimits = { tracks: TRACKS.length, cars: CAR_CHOICES.length, maxAiCars: AI_CARS.size };

/** Every car's look for the player's car choice: the AI cars get the remaining looks. */
function carLooks(choice: number): Map<string, CarLook> {
  const ai = aiLooks(choice, AI_CARS.size);
  return new Map([[PLAYER, playerLook(choice)], ...[...AI_CARS.keys()].map((id, i) => [id, ai[i]!] as const)]);
}

async function main(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#game');
  if (!canvas) throw new Error('Missing #game canvas');

  const [atlas, vehicles] = await Promise.all([
    loadAtlas(`${ASSETS}spritesheet_tiles.xml`),
    loadAtlas(`${ASSETS}spritesheet_vehicles.xml`),
  ]);

  const masks = buildSurfaceMasks(atlas);
  const parsed = new Map<number, Track>();
  const trackFor = (i: number): Track => {
    let t = parsed.get(i);
    if (!t) parsed.set(i, (t = parseTrack(TRACKS[i]!.map, masks)));
    return t;
  };

  let settings = loadSettings();
  let track = trackFor(settings.track);
  const renderer = new Renderer(canvas, track, atlas, vehicles, carLooks(settings.car));
  const camera = new Camera();
  let state: GameState;
  let player: GameState['cars'][number];
  let aiCars = new Map<string, AiProfile>();
  /** Car poses one tick before `state`, to draw in between (see render/interpolate.ts). */
  let previous = new Map<string, Pose>();
  const afterRace = document.querySelector<HTMLElement>('#after-race')!;
  /** Puts the cars on the grid; the countdown runs once the menu is closed. */
  const newRace = (): void => {
    track = trackFor(settings.track);
    renderer.setTrack(track, TRACKS[settings.track]!.surface);
    renderer.carLooks = carLooks(settings.car);
    aiCars = new Map([...AI_CARS].slice(0, settings.aiCars).map(([id, p]) => [id, withDifficulty(p, settings.difficulty)]));
    // AI cars start ahead of the player so there is something to bump into
    // A fresh seed per race (Math.random is fine out here; the sim only sees the seed)
    const seed = Math.floor(Math.random() * 2 ** 32);
    state = createGame(track, [...aiCars.keys(), PLAYER], { laps: settings.laps, seed });
    player = state.cars.find((c) => c.id === PLAYER)!;
    previous = poses(state.cars);
    camera.snapTo(player);
    renderer.effects.clear();
    afterRace.hidden = true;
  };
  newRace();

  const sound = new Sound();
  sound.enabled = settings.sound;
  // Audio may only start in a user gesture: the menu taps and keys count
  for (const type of ['pointerdown', 'keydown'] as const) window.addEventListener(type, () => sound.unlock());
  document.addEventListener('visibilitychange', () => (document.hidden ? sound.suspend() : sound.unlock()));

  const touch = setUpTouch();
  const menu = new Menu(document.querySelector<HTMLElement>('#menu')!, settings, {
    trackNames: TRACKS.map((t) => t.name),
    carLabels: CAR_CHOICES.map((c) => c.label),
    drawCar: (c, i) => drawCarPreview(c, vehicles, CAR_CHOICES[i]!.sprite),
    maxAiCars: LIMITS.maxAiCars,
    trackPreview: (i) => ({ track: trackFor(i), surface: TRACKS[i]!.surface }),
    tilt: touch.tilt,
    isTouch: () => touch.controls.visible,
    onSoundTap: () => sound.unlock(),
    onChange: (s) => {
      settings = s;
      sound.enabled = s.sound;
      saveSettings(s);
      newRace(); // the grid behind the menu follows the chosen track and cars
    },
    onStart: (s) => {
      settings = s;
      newRace();
      menu.close();
    },
  });
  const openMenu = (): void => {
    newRace();
    menu.open();
  };
  menu.open();
  document.querySelector('#restart')!.addEventListener('click', newRace);
  document.querySelector('#to-menu')!.addEventListener('click', openMenu);

  const keyboard = new Keyboard();
  const toggleDebug = (): void => {
    renderer.debug = !renderer.debug;
  };
  // Secret debug switch for phones (no keyboard): tap the minimap
  window.addEventListener('pointerdown', (e) => {
    if (!menu.isOpen && renderer.mapBox && inBox(renderer.mapBox, e.clientX, e.clientY)) toggleDebug();
  });
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.code === 'KeyG') toggleDebug();
    if (menu.isOpen) {
      if (e.code === 'Enter') {
        e.preventDefault(); // don't also click the focused menu button
        void menu.start();
      }
      return;
    }
    if (e.code === 'Escape') openMenu();
    if (e.code === 'KeyR' && showResults(state, player)) newRace();
  });

  // Fixed-timestep loop: simulation runs at TICK_RATE regardless of display refresh rate.
  const MAX_FRAME_TIME = 0.25; // avoid a spiral of death after a stalled tab
  let last = performance.now();
  let accumulator = 0;
  let fps = 60;
  let throttle = false;
  let steer = 0;

  function frame(now: number): void {
    const frameTime = Math.min((now - last) / 1000, MAX_FRAME_TIME);
    last = now;
    // Nothing moves while the menu is up
    accumulator = menu.isOpen ? 0 : accumulator + frameTime;
    if (frameTime > 0) fps = fps * 0.95 + (1 / frameTime) * 0.05;

    while (accumulator >= TICK_DT) {
      const tiltInput = { throttle: false, brake: false, steer: touch.tilt.read() };
      const digital = mergeInputs(keyboard.read(ARROWS), keyboard.read(WASD), touch.controls.read());
      const playerInput = mergeInputs(digital, tiltInput);
      steer = playerInput.steer;
      // Skid marks from cornering depend on how you steer (tilt is analog, keys snap to full lock)
      if (playerInput.steer !== 0) renderer.effects.setSteering(PLAYER, digital.steer !== 0 ? 'digital' : 'analog');
      const ownInput = player.finishTick === null ? playerInput : aiRaceInput(track, state, player, AUTOPILOT);
      // Revving on the grid is heard too (and earns the jump-start penalty)
      throttle = ownInput.throttle && player.penalty === 0;
      const inputs = new Map<string, DriverInput>([[PLAYER, ownInput]]);
      for (const car of state.cars) {
        const profile = aiCars.get(car.id);
        if (profile) inputs.set(car.id, aiRaceInput(track, state, car, profile));
      }
      const cue = countdownCue(state);
      if (cue) sound.cue(cue);
      previous = poses(state.cars);
      stepGame(track, state, inputs);
      const hit = renderer.effects.addBumps(state.bumps, PLAYER);
      if (hapticMs(hit) > 0) navigator.vibrate?.(hapticMs(hit)); // Android; iOS Safari has no vibration
      sound.bumps(state.bumps, camera.x, camera.y);
      if (renderer.effects.addContacts(state.contacts, PLAYER)) navigator.vibrate?.(60);
      sound.contacts(state.contacts, camera.x, camera.y);
      if (renderer.effects.addDrops(state.dropEvents, PLAYER)) navigator.vibrate?.(50);
      sound.drops(state.dropEvents, PLAYER, camera.x, camera.y);
      const pickup = localPickup(state.pickups, PLAYER);
      if (pickup) sound.pickup(pickup.item !== null);
      accumulator -= TICK_DT;
    }
    // Draw the cars between the last two ticks, so a screen faster than TICK_RATE doesn't judder
    const shown = { ...state, cars: interpolateCars(previous, state.cars, accumulator / TICK_DT) };
    const shownPlayer = shown.cars.find((c) => c.id === PLAYER)!;
    renderer.effects.update(shown.cars, menu.isOpen ? 0 : frameTime);
    sound.engine(menu.isOpen ? null : engineTone(forwardSpeed(player), throttle));
    sound.skid(
      new Map(
        state.cars.map((c) => [
          c.id,
          menu.isOpen ? 0 : skidLevel(renderer.effects.isMarking(c.id), Math.hypot(c.vx, c.vy), c.x - camera.x, c.y - camera.y),
        ]),
      ),
    );

    afterRace.hidden = menu.isOpen || !showResults(state, player);
    menu.update();
    renderer.hud = !menu.isOpen;
    renderer.itemKey = touch.controls.visible ? null : 'Space';
    touch.controls.setItem(itemSlot(player));
    touch.controls.setSteer(menu.isOpen ? 0 : steer);
    camera.follow(shownPlayer, frameTime);
    renderer.debugLines = touch.controls.visible ? tiltDebugLines(touch.tilt.last, touch.tilt.enabled) : [];
    renderer.draw(shown, camera, shownPlayer, fps);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

function loadSettings(): Settings {
  try {
    return parseSettings(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null'), LIMITS);
  } catch {
    return parseSettings(null, LIMITS); // private mode, blocked storage or corrupt data
  }
}

function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    // Not stored: the menu just starts from the defaults next time
  }
}

/** On-screen buttons and optional tilt steering (enabled from the menu); only shown on touch devices. */
function setUpTouch(): { controls: TouchControls; tilt: Tilt } {
  setUpMobilePage();
  const controls = new TouchControls(document.querySelector<HTMLElement>('#touch')!);
  const tilt = new Tilt();

  const show = (): void => {
    controls.show();
  };
  if (matchMedia('(pointer: coarse)').matches) show();
  else {
    // e.g. a touch laptop: show the buttons once the screen is actually touched
    window.addEventListener('pointerdown', (e) => e.pointerType === 'touch' && show());
  }
  return { controls, tilt };
}

main().catch((err: unknown) => {
  console.error(err);
  document.body.insertAdjacentHTML(
    'beforeend',
    `<pre style="position:fixed;inset:16px;color:#f66;white-space:pre-wrap">${String(err)}</pre>`,
  );
});
