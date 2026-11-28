import { AI_PROFILES, aiInput, type AiProfile } from './ai/driver';
import { ARROWS, Keyboard, WASD } from './input/keyboard';
import { mergeInputs } from './input/merge';
import { setUpMobilePage } from './input/page';
import { Tilt } from './input/tilt';
import { TouchControls } from './input/touch';
import { loadAtlas, loadImage } from './render/atlas';
import { Camera } from './render/camera';
import { Renderer } from './render/renderer';
import { buildSurfaceMasks } from './render/tiles';
import { TICK_DT, createGame, stepGame } from './sim/game';
import { parseTrack } from './sim/track';
import type { DriverInput } from './sim/types';
import { TRACK_1 } from './tracks/tracks';

const ASSETS = `${import.meta.env.BASE_URL}assets/`;
const PLAYER = 'player1';
/** Computer-driven cars and their personalities. */
const AI_CARS: ReadonlyMap<string, AiProfile> = new Map([
  ['ai1', AI_PROFILES[0]!],
  ['ai2', AI_PROFILES[1]!],
]);
const CAR_SPRITES: Record<string, string> = {
  player1: 'car_red_small_1.png',
  ai1: 'car_blue_small_3.png',
  ai2: 'car_green_small_3.png',
};

async function main(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#game');
  if (!canvas) throw new Error('Missing #game canvas');

  const carIds = [PLAYER, ...AI_CARS.keys()];
  const [atlas, ...sprites] = await Promise.all([
    loadAtlas(`${ASSETS}spritesheet_tiles.xml`),
    ...carIds.map((id) => loadImage(`${ASSETS}${CAR_SPRITES[id]}`)),
  ]);
  const carImages = new Map(carIds.map((id, i) => [id, sprites[i]!]));

  const track = parseTrack(TRACK_1, buildSurfaceMasks(atlas));
  // AI cars start ahead of the player so there is something to bump into
  const state = createGame(track, [...AI_CARS.keys(), PLAYER]);
  const player = state.cars.find((c) => c.id === PLAYER)!;

  const renderer = new Renderer(canvas, track, atlas, carImages);
  const camera = new Camera();
  camera.snapTo(player);
  const keyboard = new Keyboard();
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyG' && !e.repeat) renderer.debug = !renderer.debug;
  });
  const touch = setUpTouch();

  // Fixed-timestep loop: simulation runs at TICK_RATE regardless of display refresh rate.
  const MAX_FRAME_TIME = 0.25; // avoid a spiral of death after a stalled tab
  let last = performance.now();
  let accumulator = 0;
  let fps = 60;

  function frame(now: number): void {
    const frameTime = Math.min((now - last) / 1000, MAX_FRAME_TIME);
    last = now;
    accumulator += frameTime;
    if (frameTime > 0) fps = fps * 0.95 + (1 / frameTime) * 0.05;

    while (accumulator >= TICK_DT) {
      const tiltInput = { throttle: false, brake: false, steer: touch.tilt.read() };
      const playerInput = mergeInputs(keyboard.read(ARROWS), keyboard.read(WASD), touch.controls.read(), tiltInput);
      const inputs = new Map<string, DriverInput>([[PLAYER, playerInput]]);
      for (const car of state.cars) {
        const profile = AI_CARS.get(car.id);
        if (profile) inputs.set(car.id, aiInput(track, car, profile));
      }
      stepGame(track, state, inputs);
      accumulator -= TICK_DT;
    }

    camera.follow(player, frameTime);
    renderer.draw(state, camera, player, fps);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

/** On-screen buttons and optional tilt steering; only shown on touch devices. */
function setUpTouch(): { controls: TouchControls; tilt: Tilt } {
  setUpMobilePage();
  const controls = new TouchControls(document.querySelector<HTMLElement>('#touch')!);
  const tilt = new Tilt();
  const tiltButton = document.querySelector<HTMLButtonElement>('#tilt')!;

  const show = (): void => {
    controls.show();
    if (Tilt.supported) tiltButton.hidden = false;
  };
  if (matchMedia('(pointer: coarse)').matches) show();
  else {
    // e.g. a touch laptop: show the buttons once the screen is actually touched
    window.addEventListener('pointerdown', (e) => e.pointerType === 'touch' && show());
  }

  tiltButton.addEventListener('click', async () => {
    tilt.enabled = tilt.enabled ? false : await tilt.enable();
    tiltButton.textContent = `Tilt: ${tilt.enabled ? 'on' : 'off'}`;
    tiltButton.classList.toggle('on', tilt.enabled);
  });
  return { controls, tilt };
}

main().catch((err: unknown) => {
  console.error(err);
  document.body.insertAdjacentHTML(
    'beforeend',
    `<pre style="position:fixed;inset:16px;color:#f66;white-space:pre-wrap">${String(err)}</pre>`,
  );
});
