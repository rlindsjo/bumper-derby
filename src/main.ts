import { ARROWS, Keyboard, WASD } from './input/keyboard';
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

async function main(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#game');
  if (!canvas) throw new Error('Missing #game canvas');

  const [atlas, carImage] = await Promise.all([
    loadAtlas(`${ASSETS}spritesheet_tiles.xml`),
    loadImage(`${ASSETS}car_red_small_1.png`),
  ]);
  const track = parseTrack(TRACK_1, buildSurfaceMasks(atlas));
  const state = createGame(track, [PLAYER]);
  const player = state.cars.find((c) => c.id === PLAYER)!;

  const renderer = new Renderer(canvas, track, atlas, carImage);
  const camera = new Camera();
  camera.snapTo(player);
  const keyboard = new Keyboard();
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyG' && !e.repeat) renderer.debug = !renderer.debug;
  });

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
      const input = mergeInputs(keyboard.read(ARROWS), keyboard.read(WASD));
      stepGame(track, state, new Map([[PLAYER, input]]));
      accumulator -= TICK_DT;
    }

    camera.follow(player, frameTime);
    renderer.draw(state, camera, player, fps);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

/** Single player for now: either key set drives the car. */
function mergeInputs(a: DriverInput, b: DriverInput): DriverInput {
  return {
    throttle: a.throttle || b.throttle,
    brake: a.brake || b.brake,
    steer: a.steer !== 0 ? a.steer : b.steer,
  };
}

main().catch((err: unknown) => {
  console.error(err);
  document.body.insertAdjacentHTML(
    'beforeend',
    `<pre style="position:fixed;inset:16px;color:#f66;white-space:pre-wrap">${String(err)}</pre>`,
  );
});
