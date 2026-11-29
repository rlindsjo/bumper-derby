import { AI_PROFILES, aiRaceInput, withDifficulty } from './ai/driver';
import { DRIVER_CARS, DRIVER_PROFILES } from './ai/drivers';
import { ARROWS, Keyboard, WASD } from './input/keyboard';
import { mergeInputs } from './input/merge';
import { setUpMobilePage } from './input/page';
import { Tilt, tiltDebugLines } from './input/tilt';
import { TouchControls } from './input/touch';
import type { Drivers } from './net/drivers';
import type { NetMessage } from './net/protocol';
import { GuestRace, HostRace, LocalRace, type RaceRunner, type TickHooks } from './net/race';
import { SOLO_ID, gridIds, maxAiCars, raceSetup, soloSetup, type Lobby, type LobbyLimits, type RaceSetup } from './net/lobby';
import { roomFromText } from './net/relay';
import { loadAtlas } from './render/atlas';
import { Camera } from './render/camera';
import { CAR_CHOICES, MAX_AI_CARS, PAINT, aiLooks, drawCarPreview, raceLooks } from './render/cars';
import { hapticMs } from './render/effects';
import { inBox } from './render/minimap';
import { interpolateCars, poses, type Pose } from './render/interpolate';
import { itemSlot, localPickup } from './render/items';
import { Renderer, showResults } from './render/renderer';
import { Smoothing, shiftPoses } from './render/smoothing';
import { Sound, countdownCue, engineTone, skidLevel } from './render/sound';
import { buildSurfaceMasks } from './render/tiles';
import { topSpeed } from './sim/car';
import { TICK_DT, createGame } from './sim/game';
import { CAR_CLASSES, carClass } from './sim/spec';
import { parseTrack } from './sim/track';
import type { Track } from './sim/track';
import { forwardSpeed, type GameState } from './sim/types';
import { TRACKS } from './tracks/tracks';
import { Help } from './ui/help';
import { Menu } from './ui/menu';
import { NetPanel } from './ui/netpanel';
import { MAX_LAPS, carStep, parseSettings, type Settings, type SettingsLimits } from './ui/settings';

const ASSETS = `${import.meta.env.BASE_URL}art/`;
/** Ids of the computer-driven cars; who drives each is drawn per race (`aiLooks`). */
const AI_IDS = Array.from({ length: MAX_AI_CARS }, (_, i) => `ai${i + 1}`);
/** Drives the player's car once it has crossed the finish line. */
const AUTOPILOT = AI_PROFILES[2]!;
const SETTINGS_KEY = 'bumper-derby.settings';
const LIMITS: SettingsLimits = { tracks: TRACKS.length, cars: CAR_CHOICES.length, maxAiCars: AI_IDS.length };
const LOBBY_LIMITS: LobbyLimits = { ...LIMITS, maxLaps: MAX_LAPS };

/** A fresh seed per race (Math.random is fine out here; the sim only sees the seed). */
const newSeed = (): number => Math.floor(Math.random() * 2 ** 32);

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
  /** Seed of the next solo race: kept until it starts, so the grid behind the menu is the one raced. */
  let soloSeed = newSeed();
  const solo = (): RaceSetup => soloSetup(settings, settings.name, settings.car, settings.carClass, soloSeed);
  /** The computer cars in a race (grid order) and the drivers drawn for them. */
  const aiDrivers = (setup: RaceSetup) => {
    const ids = AI_IDS.slice(0, setup.aiCars);
    return { ids, looks: aiLooks(setup.players.map((p) => p.car), ids.length, setup) };
  };
  let track = trackFor(settings.track);
  /** This device's car id: SOLO_ID alone, the lobby's id in a multiplayer race. */
  let me = SOLO_ID;
  const renderer = new Renderer(canvas, track, atlas, vehicles, raceLooks(solo().players, me, [], []));
  const camera = new Camera();
  let race: RaceRunner;
  /** The local player's car in the race as it stands (a guest's game is replaced by snapshots). */
  const player = (): GameState['cars'][number] => race.state.cars.find((c) => c.id === race.me)!;
  /** Car poses one tick before `race.state`, to draw in between (see render/interpolate.ts). */
  let previous = new Map<string, Pose>();
  /** Hides a guest's cars jumping when a snapshot corrects them. */
  const smoothing = new Smoothing();
  const afterRace = document.querySelector<HTMLElement>('#after-race')!;
  /**
   * Puts the cars on the grid; the countdown runs once the menu is closed. `networked`: the
   * race the lobby started, run with the other devices (else one on this device alone, such
   * as the grid shown behind the menu).
   */
  const newRace = (setup: RaceSetup = solo(), networked = false): void => {
    track = trackFor(setup.track);
    renderer.setTrack(track, TRACKS[setup.track]!.surface);
    const grid = gridIds(setup, AI_IDS);
    const { ids: ai, looks } = aiDrivers(setup);
    renderer.carLooks = raceLooks(setup.players, me, ai, looks);
    const drivers: Drivers = {
      ai: new Map(ai.map((id, i) => [id, withDifficulty(DRIVER_PROFILES[looks[i]!.name]!, setup.difficulty)])),
      autopilot: AUTOPILOT,
    };
    const specs = Object.fromEntries([
      ...setup.players.map((p) => [p.id, carClass(p.carClass).spec] as const),
      ...ai.map((id, i) => [id, carClass(DRIVER_CARS[looks[i]!.name]).spec] as const),
    ]);
    const state = createGame(track, grid, { laps: setup.laps, seed: setup.seed, aiCars: ai, specs });
    if (networked && net.host) {
      const guests = setup.players.map((p) => p.id).filter((id) => id !== me);
      const host = net.host;
      race = new HostRace(track, state, me, drivers, guests, setup.seed, (m) => host.sendRace(m));
      host.onrace = onRaceMessage;
    } else if (networked && net.guest) {
      const guest = net.guest;
      race = new GuestRace(track, state, me, drivers, setup.seed, (m) => guest.sendRace(m));
      guest.onrace = onRaceMessage;
    } else {
      race = new LocalRace(track, state, me, drivers);
    }
    previous = poses(state.cars);
    smoothing.clear();
    camera.snapTo(player());
    renderer.effects.clear();
    afterRace.hidden = true;
  };
  /** Inputs (host) and snapshots (guest) from the other devices. */
  const onRaceMessage = (m: NetMessage): void => {
    if (race instanceof HostRace) race.receive(m);
    else if (race instanceof GuestRace) {
      const corrections = race.receive(m);
      if (corrections.size === 0) return;
      smoothing.add(corrections);
      previous = shiftPoses(previous, corrections);
    }
  };

  const sound = new Sound();
  sound.enabled = settings.sound;
  // Audio may only start in a user gesture: the menu taps and keys count
  for (const type of ['pointerdown', 'keydown'] as const) window.addEventListener(type, () => sound.unlock());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return sound.suspend();
    sound.unlock();
    renderer.refresh();
  });
  // Turning the phone can leave the same stuck canvas layer on iOS
  screen.orientation?.addEventListener('change', () => renderer.refresh());

  const touch = setUpTouch();
  const help = new Help(document.querySelector<HTMLElement>('#help')!, (c, sprite) => drawCarPreview(c, vehicles, sprite));
  const menu = new Menu(document.querySelector<HTMLElement>('#menu')!, settings, {
    trackNames: TRACKS.map((t) => t.name),
    carLabels: CAR_CHOICES.map((c) => c.label),
    carClasses: Object.fromEntries(CAR_CLASSES.map((c) => [c.id, c])),
    drawCar: (c, i) => drawCarPreview(c, vehicles, CAR_CHOICES[i]!.sprite),
    maxAiCars: LIMITS.maxAiCars,
    trackPreview: (i) => ({ track: trackFor(i), surface: TRACKS[i]!.surface }),
    tilt: touch.tilt,
    help,
    isTouch: () => touch.controls.visible,
    onSoundTap: () => sound.unlock(),
    onChange: (s) => {
      const delta = carStep(settings.car, s.car, CAR_CHOICES.length);
      if (net.role === 'solo') {
        settings = s;
        newRace(); // the grid behind the menu follows the chosen track and cars
      } else {
        // The lobby decides: the host's rules may be clamped, a car may be taken
        const rules = net.role === 'host' ? net.setRules(s) : settings;
        const car = delta === 0 ? settings.car : net.pickCar(s.car, delta);
        if (s.carClass !== settings.carClass) net.pickCarClass(s.carClass);
        settings = { ...s, track: rules.track, laps: rules.laps, aiCars: rules.aiCars, difficulty: rules.difficulty, car };
        menu.setSettings(settings);
      }
      sound.enabled = settings.sound;
      // A guest's menu shows the host's race: only its own choices are remembered
      saveSettings(net.role === 'guest' ? { ...loadSettings(), car: settings.car, carClass: s.carClass, steering: s.steering, sound: s.sound } : settings);
    },
    onStart: (s) => {
      settings = s;
      startRace();
      menu.close();
    },
  });
  /** Solo: a new race from the menu. Host: a new race for everyone (guests start on its message). */
  const startRace = (): void => {
    if (net.role === 'guest') return;
    if (net.host) newRace(net.host.start(newSeed()), true);
    else {
      newRace(solo());
      soloSeed = newSeed(); // other drivers next time
    }
  };
  /** The grid behind the menu, as the lobby stands (or the solo race): the one that will race. */
  const showLobby = (lobby: Lobby | null): void => newRace(lobby ? raceSetup(lobby) : solo());
  const net = new NetPanel(document.querySelector<HTMLElement>('#menu')!, document.querySelector<HTMLElement>('#connect')!, {
    limits: LOBBY_LIMITS,
    name: () => settings.name,
    car: () => settings.car,
    carClass: () => settings.carClass,
    rules: () => settings,
    seed: () => soloSeed,
    paint: (car) => PAINT[(CAR_CHOICES[car] ?? CAR_CHOICES[0]!).colour],
    onName: (name) => {
      settings = { ...settings, name };
      saveSettings(net.role === 'guest' ? { ...loadSettings(), name } : settings);
    },
    onLobby: (lobby, id) => {
      me = id;
      const mine = lobby.players.find((p) => p.id === id);
      settings = { ...settings, track: lobby.track, laps: lobby.laps, aiCars: lobby.aiCars, difficulty: lobby.difficulty, car: mine?.car ?? settings.car, carClass: mine?.carClass ?? settings.carClass };
      menu.setMaxAiCars(maxAiCars(lobby, LOBBY_LIMITS));
      menu.setGuest(net.role === 'guest');
      menu.setSettings(settings);
      if (menu.isOpen) showLobby(lobby); // a running race keeps its grid
    },
    onStart: (setup, id) => {
      me = id;
      newRace(setup, true);
      menu.close();
    },
    onHostMenu: () => {
      if (menu.isOpen) return;
      openMenu();
      menu.notice('The host went back to the menu');
    },
    onSolo: (reason) => {
      me = SOLO_ID;
      settings = loadSettings();
      menu.setMaxAiCars(LIMITS.maxAiCars);
      menu.setGuest(false);
      menu.setSettings(settings);
      newRace();
      menu.open();
      if (reason) menu.notice(reason);
    },
  });
  newRace();
  const openMenu = (): void => {
    net.host?.toMenu(); // the race is off for everyone
    showLobby(net.host?.lobby ?? net.guest?.lobby ?? null);
    menu.open();
  };
  menu.open();
  // Opened from a host's QR code: join its room (and drop the link, so a reload starts afresh)
  const linked = roomFromText(location.href);
  if (linked) {
    history.replaceState(null, '', location.pathname + location.search);
    net.joinLink(linked);
  }
  const restart = document.querySelector<HTMLElement>('#restart')!;
  restart.addEventListener('click', startRace);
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
    if (help.isOpen) {
      if (e.code === 'Escape') help.close();
      return; // Enter clicks the focused Close button
    }
    if (menu.isOpen) {
      if (e.key === '?') help.open();
      if (e.code === 'Enter') {
        e.preventDefault(); // don't also click the focused menu button
        void menu.start();
      }
      return;
    }
    if (e.code === 'Escape') openMenu();
    if (e.code === 'KeyR' && showResults(race.state, player())) startRace();
  });

  // Fixed-timestep loop: simulation runs at TICK_RATE regardless of display refresh rate.
  const MAX_FRAME_TIME = 0.25; // avoid a spiral of death after a stalled tab
  let last = performance.now();
  let accumulator = 0;
  let fps = 60;
  let throttle = false;
  let steer = 0;
  const hooks: TickHooks = {
    before: (state) => {
      const cue = countdownCue(state);
      if (cue) sound.cue(cue);
      previous = poses(state.cars);
    },
    after: (state) => {
      const me = race.me;
      const hit = renderer.effects.addBumps(state.bumps, me);
      if (hapticMs(hit) > 0) navigator.vibrate?.(hapticMs(hit)); // Android; iOS Safari has no vibration
      sound.bumps(state.bumps, camera.x, camera.y);
      if (renderer.effects.addContacts(state.contacts, me)) navigator.vibrate?.(60);
      sound.contacts(state.contacts, camera.x, camera.y);
      if (renderer.effects.addDrops(state.dropEvents, me)) navigator.vibrate?.(50);
      sound.drops(state.dropEvents, me, camera.x, camera.y);
      if (localPickup(state.pickups, me)) sound.pickup();
      sound.trains(state.cars, camera.x, camera.y);
    },
  };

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
      if (playerInput.steer !== 0) renderer.effects.setSteering(race.me, digital.steer !== 0 ? 'digital' : 'analog');
      // Revving on the grid is heard too (still on the throttle at GO earns the jump-start penalty); after the line the autopilot drives
      const car = player();
      const driven = car.finishTick === null ? playerInput : aiRaceInput(track, race.state, car, AUTOPILOT);
      throttle = driven.throttle && car.penalty === 0;
      race.slot(playerInput, hooks);
      accumulator -= TICK_DT;
    }
    const state = race.state;
    // Draw the cars between the last two ticks, so a screen faster than TICK_RATE doesn't judder,
    // and where a guest saw them before the last snapshot moved them
    smoothing.update(menu.isOpen ? 1 : frameTime);
    const shown = { ...state, cars: smoothing.apply(interpolateCars(previous, state.cars, accumulator / TICK_DT)) };
    const shownPlayer = shown.cars.find((c) => c.id === race.me)!;
    renderer.effects.update(shown.cars, menu.isOpen ? 0 : frameTime);
    sound.engine(menu.isOpen ? null : engineTone(forwardSpeed(player()), throttle, topSpeed(player())));
    sound.skid(
      new Map(
        state.cars.map((c) => [
          c.id,
          menu.isOpen ? 0 : skidLevel(renderer.effects.isMarking(c.id), Math.hypot(c.vx, c.vy), c.x - camera.x, c.y - camera.y),
        ]),
      ),
    );

    afterRace.hidden = menu.isOpen || !showResults(state, player());
    restart.hidden = net.role === 'guest'; // the host starts the next race
    menu.update();
    renderer.hud = !menu.isOpen;
    renderer.itemKey = touch.controls.visible ? null : 'Space';
    touch.controls.setItem(itemSlot(player()));
    touch.controls.setSteer(menu.isOpen ? 0 : steer);
    camera.follow(shownPlayer, frameTime);
    renderer.debugLines = [
      ...(touch.controls.visible ? tiltDebugLines(touch.tilt.last, touch.tilt.enabled) : []),
      ...(race instanceof HostRace ? [...race.late].map(([id, n]) => `${id}: ${n} late inputs`) : []),
    ];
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
