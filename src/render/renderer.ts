import { TICK_RATE, countdownSeconds, currentLap, isWrongWay, position, raceTime, standings } from '../sim/game';
import { CELL_SIZE, TILE_SIZE, isOnRoad, tileAt, type Track } from '../sim/track';
import type { Surface } from '../tracks/tracks';
import { forwardSpeed, type CarState, type Drop, type GameState, type ItemKind } from '../sim/types';
import type { Atlas } from './atlas';
import { carDrawSize, paintOf, type CarLook } from './cars';
import { clampView, type Camera } from './camera';
import { Effects } from './effects';
import { formatTime, ordinal, startBanner } from './format';
import { hudTimes } from './hud';
import { drawTrackShape, fitToBox, minimapBox, type Fit, type MapBox } from './minimap';
import { ITEM_LOOKS, allAboard, boostFlame, boxScale, crackle, dropBlobs, dropFade, gooBlobs, itemSlot, reverseArrows, svgDataUrl, trainMorph } from './items';
import { ITEMS } from '../sim/items';
import { ART_TILE, grassFrame, roadFrame } from './tiles';
import { chunkRects, intersect, type Rect } from './chunks';
import { backingSize } from './backing';

/** Font stack for the HUD: a rounder, heavier face where the system has one. */
const HUD_FONT = '"Avenir Next", "Segoe UI", Roboto, system-ui, sans-serif';
const hudFont = (px: number, weight = 700, italic = false): string =>
  `${italic ? 'italic ' : ''}${weight} ${px}px ${HUD_FONT}`;

/** Width (across the car) of the car icons in the results list; their length follows the body shape. */
const RESULTS_CAR_WIDTH = 18;

/** Pre-rendered minimap background for one track, surface and size. */
interface Minimap {
  track: Track;
  key: string;
  canvas: HTMLCanvasElement;
  fit: Fit;
}

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private map: MapChunk[];
  debug = false;
  /** Off while the start menu covers the screen. */
  hud = true;
  /** Extra text shown in the HUD while debug is on (e.g. tilt sensor values). */
  debugLines: string[] = [];
  /** Key named under the HUD item slot; null on touch screens (they have a button). */
  itemKey: string | null = 'Space';
  /** Sparks, pops, skid marks and camera shake; fed with the sim's bump events. */
  readonly effects = new Effects();
  private surface: Surface = 'asphalt';
  private minimap: Minimap | null = null;
  /** Where the minimap was last drawn (null while it isn't shown); tapping it toggles debug. */
  mapBox: MapBox | null = null;
  /** Item icons drawn from SVG (items without a fitting emoji), by item kind. */
  private readonly icons = new Map<ItemKind, HTMLImageElement>(
    (Object.entries(ITEM_LOOKS) as [ItemKind, (typeof ITEM_LOOKS)[ItemKind]][])
      .filter(([, look]) => look.svg)
      .map(([kind, look]) => {
        const img = new Image();
        img.src = svgDataUrl(look.svg!);
        return [kind, img];
      }),
  );

  constructor(
    private canvas: HTMLCanvasElement,
    private track: Track,
    private readonly atlas: Atlas,
    private readonly vehicles: Atlas,
    /** Look of every car by id; replaced when the player picks another car. */
    public carLooks: ReadonlyMap<string, CarLook>,
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D not supported');
    this.ctx = ctx;
    this.map = renderMap(track, atlas);
  }

  /** Switch to another track or road surface (pre-renders its map). */
  setTrack(track: Track, surface: Surface): void {
    if (track === this.track && surface === this.surface) return;
    this.track = track;
    this.surface = surface;
    freeMap(this.map);
    this.map = renderMap(track, this.atlas, surface);
  }

  /**
   * Fresh canvases after the app was in the background (locked, switched away): iOS can
   * leave the game canvas's on-screen layer stuck, showing stale or stretched frames in part
   * of the screen, so swap in a new canvas element and redraw the map pieces.
   */
  refresh(): void {
    freeMap(this.map);
    this.map = renderMap(this.track, this.atlas, this.surface);
    const fresh = this.canvas.cloneNode(false) as HTMLCanvasElement; // same id, class, style
    const ctx = fresh.getContext('2d');
    if (!ctx) return;
    this.canvas.replaceWith(fresh);
    this.canvas.width = this.canvas.height = 0; // give the old one's memory back now
    this.canvas = fresh;
    this.ctx = ctx;
    if (this.minimap) this.minimap.key = '';
  }

  /**
   * Keep the backing store matching the canvas's CSS size; checked every frame, since a
   * home-screen app on iOS can change size (rotation, status bar) without a resize event.
   */
  private fit(w: number, h: number): number {
    const size = backingSize(w, h, window.devicePixelRatio);
    if (this.canvas.width !== size.width) this.canvas.width = size.width;
    if (this.canvas.height !== size.height) this.canvas.height = size.height;
    return size.scale;
  }

  /** World px per CSS px: 1 on a desktop, zoomed out on small (phone) screens. */
  private zoom(): number {
    return Math.min(1, Math.max(0.5, Math.min(this.canvas.clientWidth, this.canvas.clientHeight) / 700));
  }

  draw(state: GameState, camera: Camera, localCar: CarState, fps: number): void {
    const { ctx } = this;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const dpr = this.fit(w, h);
    const zoom = this.zoom();

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#1e1e1e';
    ctx.fillRect(0, 0, w, h);

    // World space
    ctx.translate(w / 2, h / 2);
    ctx.scale(zoom, zoom);
    // Stop scrolling at the map edge (shake included) so nothing beyond it shows
    const vw = w / zoom;
    const vh = h / zoom;
    const shake = this.effects.shake();
    const cx = clampView(camera.x - shake.x, vw, this.track.cols * TILE_SIZE);
    const cy = clampView(camera.y - shake.y, vh, this.track.rows * TILE_SIZE);
    ctx.translate(-cx, -cy);

    // Only copy the visible part of the pre-rendered map (which is at art resolution)
    const k = TILE_SIZE / ART_TILE; // world px per map px
    const sx = Math.max(0, Math.floor((cx - vw / 2) / k));
    const sy = Math.max(0, Math.floor((cy - vh / 2) / k));
    const visible = { x: sx, y: sy, w: Math.ceil((cx + vw / 2) / k) + 1 - sx, h: Math.ceil((cy + vh / 2) / k) + 1 - sy };
    for (const chunk of this.map) {
      const r = intersect(chunk.rect, visible);
      if (!r) continue;
      const { x, y } = chunk.rect;
      ctx.drawImage(chunk.canvas, r.x - x, r.y - y, r.w, r.h, r.x * k, r.y * k, r.w * k, r.h * k);
    }

    this.effects.drawMarks(ctx);
    if (this.debug) this.drawDebug(state);
    for (const drop of state.drops) this.drawDrop(drop);
    this.drawItemBoxes(state);

    for (const car of state.cars) this.drawCar(car);
    this.effects.drawOver(ctx);

    // Screen space
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.mapBox = null;
    if (!this.hud) return;
    this.drawHud(state, localCar, w, h, fps);
    if (showResults(state, localCar)) this.drawResults(state, localCar, w, h);
    else this.drawMinimap(state, localCar, w, h);
  }

  private drawCar(car: CarState): void {
    const { ctx } = this;
    ctx.save();
    ctx.translate(car.x, car.y);
    // Sprites face up (-y); turn them to face +x, matching angle 0
    ctx.rotate(car.angle + Math.PI / 2);
    if (car.bumpTime > 0) this.drawBumpGlow(car.bumpTime);
    const look = this.carLooks.get(car.id);
    const size = look ? carDrawSize(this.vehicles.frame(look.sprite)) : { w: 25, h: 44 };
    if (car.boostTime > 0) this.drawBoostFlame(car.boostTime, size.h / 2);
    const morph = trainMorph(car.trainTime);
    if (look && morph < 1) this.vehicles.draw(ctx, look.sprite, -size.w / 2, -size.h / 2, size.w, size.h);
    if (morph > 0) this.drawTrain(morph, car.trainTime);
    if (car.sparkTime > 0) this.drawSparkArmed(car.sparkTime);
    if (car.shockTime > 0) this.drawShocked(car.shockTime);
    if (car.reverseTime > 0) this.drawReverseArmed(car.reverseTime);
    if (car.slowTime > 0) this.drawSlowArmed(car.slowTime);
    ctx.restore();
    // Status icons above the car, side by side when it has both
    const both = car.reversedTime > 0 && car.slowedTime > 0;
    if (car.reversedTime > 0) this.drawReversed(car, both ? -20 : 0);
    if (car.slowedTime > 0) this.drawSlowed(car, both ? 20 : 0);
  }

  /**
   * An express train in place of the car (sprite space, the front is -y), seen from above:
   * cowcatcher and lamp in front, black boiler with brass bands, chimney and dome, red cab.
   * `scale` grows it in and out of the car.
   */
  private drawTrain(scale: number, secondsLeft: number): void {
    const { ctx } = this;
    ctx.save();
    ctx.scale(scale, scale);
    const rect = (x: number, y: number, w: number, h: number, r: number, fill: string | CanvasGradient) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      ctx.fill();
    };
    const disc = (x: number, y: number, r: number, fill: string) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    };
    rect(-13, -27, 30, 58, 5, 'rgba(0, 0, 0, 0.3)'); // shadow
    rect(-15, -30, 30, 58, 4, '#2c2c2e'); // chassis
    // Cowcatcher
    ctx.fillStyle = '#8e8e93';
    ctx.beginPath();
    ctx.moveTo(-14, -30);
    ctx.lineTo(0, -38);
    ctx.lineTo(14, -30);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#48484a';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (const x of [-8, 0, 8]) {
      ctx.moveTo(x, -30);
      ctx.lineTo(x * 0.4, -35);
    }
    ctx.stroke();
    // Boiler: a cylinder lit from the left
    const boiler = ctx.createLinearGradient(-10, 0, 10, 0);
    boiler.addColorStop(0, '#5a5a60');
    boiler.addColorStop(0.35, '#1c1c1e');
    boiler.addColorStop(1, '#0a0a0c');
    rect(-10, -29, 20, 37, 6, boiler);
    for (const y of [-22, -12, -1]) rect(-10, y, 20, 2.5, 1, '#d4a017');
    // Chimney (puffing: its rim pulses) and dome
    disc(0, -19, 6 + 0.6 * Math.sin(secondsLeft * 30), '#3a3a3c');
    disc(0, -19, 3.8, '#111');
    disc(0, -6, 4, '#d4a017');
    disc(-1.2, -7.2, 1.4, '#fff3b0');
    // Cab with its roof
    rect(-14, 8, 28, 19, 3, '#d70015');
    rect(-11, 11, 22, 13, 2, '#ff453a');
    // Headlamp
    disc(0, -29.5, 2.8, '#fff6c8');
    ctx.restore();
  }

  /** Green glow and goo blobs oozing round a car armed with slow. */
  private drawSlowArmed(secondsLeft: number): void {
    const blobs = gooBlobs(secondsLeft);
    if (blobs.length === 0) return;
    const { ctx } = this;
    const glow = ctx.createRadialGradient(0, 0, 10, 0, 0, 34);
    glow.addColorStop(0, 'rgba(48, 209, 88, 0.35)');
    glow.addColorStop(1, 'rgba(48, 209, 88, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.ellipse(0, 0, 26, 34, 0, 0, Math.PI * 2);
    ctx.fill();
    for (const [grow, color] of [[1.5, 'rgba(0, 0, 0, 0.3)'], [0, '#30d158']] as const) {
      ctx.fillStyle = color;
      for (const b of blobs) {
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r + grow, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // A shine on each blob, so it reads as goo
    ctx.fillStyle = 'rgba(220, 255, 225, 0.8)';
    for (const b of blobs) {
      ctx.beginPath();
      ctx.arc(b.x - b.r * 0.35, b.y - b.r * 0.35, b.r * 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** A slowed car: a snail creeps along above it (world space, upright). */
  private drawSlowed(car: CarState, dx: number): void {
    const { ctx } = this;
    const t = car.slowedTime;
    const scale = Math.min((ITEMS.slowedDuration - t) / 0.15, 1);
    ctx.save();
    ctx.globalAlpha = Math.min(t / 0.5, 1);
    ctx.translate(car.x + dx, car.y - 42);
    ctx.translate(Math.sin(t * 3) * 3, 0); // creeping to and fro
    ctx.scale(scale, scale);
    ctx.beginPath();
    ctx.arc(0, 0, 17, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fill();
    ctx.font = '22px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ITEM_LOOKS.slow.icon, 0, 1);
    ctx.restore();
  }

  /** Purple glow and two circular arrows spinning round a car armed with reverse. */
  private drawReverseArmed(secondsLeft: number): void {
    const arrows = reverseArrows(secondsLeft);
    if (arrows.length === 0) return;
    const { ctx } = this;
    const glow = ctx.createRadialGradient(0, 0, 10, 0, 0, 34);
    glow.addColorStop(0, 'rgba(191, 90, 242, 0.35)');
    glow.addColorStop(1, 'rgba(191, 90, 242, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.ellipse(0, 0, 26, 34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.scale(0.8, 1); // cars are long
    const r = 33;
    ctx.lineCap = 'round';
    for (const [width, color] of [[6, 'rgba(0, 0, 0, 0.35)'], [3.5, '#bf5af2']] as const) {
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      for (const { start, end } of arrows) {
        ctx.beginPath();
        ctx.arc(0, 0, r, start, end);
        ctx.stroke();
        // Arrowhead at the end, pointing on round the circle
        const ex = Math.cos(end) * r;
        const ey = Math.sin(end) * r;
        const tx = -Math.sin(end);
        const ty = Math.cos(end);
        const nx = Math.cos(end);
        const ny = Math.sin(end);
        const head = width === 6 ? 8 : 6.5;
        ctx.beginPath();
        ctx.moveTo(ex + tx * head, ey + ty * head);
        ctx.lineTo(ex + nx * head * 0.8, ey + ny * head * 0.8);
        ctx.lineTo(ex - nx * head * 0.8, ey - ny * head * 0.8);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
  }

  /** A car with left and right swapped: the reverse icon wobbles above it (world space, upright). */
  private drawReversed(car: CarState, dx: number): void {
    const { ctx } = this;
    const img = this.icons.get('reverse');
    const t = car.reversedTime;
    // Pops in, then fades out over the last half second
    const scale = Math.min((ITEMS.reversedDuration - t) / 0.15, 1);
    ctx.save();
    ctx.globalAlpha = Math.min(t / 0.5, 1);
    ctx.translate(car.x + dx, car.y - 42);
    ctx.rotate(Math.sin(t * 9) * 0.35);
    ctx.scale(scale, scale);
    ctx.beginPath();
    ctx.arc(0, 0, 17, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fill();
    if (img?.complete && img.naturalWidth > 0) ctx.drawImage(img, -16, -16, 32, 32);
    ctx.restore();
  }

  /** Yellow crackle around a car armed with a spark; flickers during the last half second. */
  private drawSparkArmed(secondsLeft: number): void {
    if (secondsLeft < 0.5 && Math.floor(secondsLeft * 16) % 2 === 1) return;
    const { ctx } = this;
    const glow = ctx.createRadialGradient(0, 0, 10, 0, 0, 34);
    glow.addColorStop(0, 'rgba(255, 214, 10, 0.35)');
    glow.addColorStop(1, 'rgba(255, 214, 10, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.ellipse(0, 0, 26, 34, 0, 0, Math.PI * 2);
    ctx.fill();
    this.drawBolts(crackle(secondsLeft * 20, 6, 18, 34), '#fff6c8', '#ffd60a');
  }

  /** Blue-white bolts over a car that was shocked by a spark. */
  private drawShocked(secondsLeft: number): void {
    this.drawBolts(crackle(secondsLeft * 25 + 1000, 4, 2, 26), '#ffffff', '#64d2ff');
  }

  private drawBolts(bolts: { x: number; y: number }[][], core: string, halo: string): void {
    const { ctx } = this;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const [width, color] of [[4, halo], [1.5, core]] as const) {
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.beginPath();
      for (const bolt of bolts) bolt.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Pulsing orange aura around a car in bump mode; flickers during the last half second. */
  private drawBumpGlow(secondsLeft: number): void {
    const { ctx } = this;
    if (secondsLeft < 0.5 && Math.floor(secondsLeft * 16) % 2 === 1) return;
    const pulse = 0.5 + 0.5 * Math.sin(secondsLeft * 18);
    const r = 34 + 4 * pulse;
    const glow = ctx.createRadialGradient(0, 0, 8, 0, 0, r);
    glow.addColorStop(0, 'rgba(255, 149, 0, 0.75)');
    glow.addColorStop(0.6, `rgba(255, 59, 48, ${0.35 + 0.25 * pulse})`);
    glow.addColorStop(1, 'rgba(255, 59, 48, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.75, r, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  /** A patch of oil (black, with a rainbow sheen) or sand (a pale heap with grains) on the track. */
  private drawDrop(drop: Drop): void {
    const { ctx } = this;
    const { scale, alpha } = dropFade(drop.life);
    const blobs = dropBlobs(drop);
    const shape = new Path2D();
    for (const b of blobs) {
      shape.moveTo(b.x + b.r, b.y);
      shape.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    }
    const R = ITEMS.dropRadius;
    ctx.save();
    ctx.translate(drop.x, drop.y);
    ctx.scale(scale, scale);
    ctx.globalAlpha = alpha;
    if (drop.kind === 'oil') {
      ctx.fillStyle = 'rgba(10, 10, 14, 0.9)';
      ctx.fill(shape);
      ctx.clip(shape);
      // Thin film colours, as on a puddle of oil
      ctx.lineWidth = 2.5;
      const rings = [['rgba(142, 140, 255, 0.45)', 0.75], ['rgba(100, 210, 255, 0.4)', 0.58], ['rgba(255, 122, 217, 0.35)', 0.42]] as const;
      for (const [color, k] of rings) {
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.arc(-R * 0.15, -R * 0.15, R * k, Math.PI * 0.9 + drop.seed * 2, Math.PI * 1.9 + drop.seed * 2);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.beginPath();
      ctx.ellipse(-R * 0.3, -R * 0.35, R * 0.18, R * 0.08, -0.6, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.save();
      ctx.translate(1.5, 2.5);
      ctx.fillStyle = 'rgba(110, 76, 24, 0.55)';
      ctx.fill(shape);
      ctx.restore();
      ctx.fillStyle = '#dcb468';
      ctx.fill(shape);
      ctx.clip(shape);
      // Grains, placed by the seed like the outline
      for (let i = 0; i < 16; i++) {
        const a = (i * 2.399 + drop.seed * 6.283) % (Math.PI * 2);
        const d = R * Math.sqrt(((i * 0.618 + drop.seed) % 1)) * 0.9;
        ctx.fillStyle = i % 3 === 0 ? '#f4dea4' : '#a77d34';
        ctx.fillRect(Math.cos(a) * d - 1, Math.sin(a) * d - 1, 2, 2);
      }
    }
    ctx.restore();
  }

  /** Item boxes: slowly turning, bobbing "?" cubes; broken ones grow back in before they return. */
  private drawItemBoxes(state: GameState): void {
    const { ctx } = this;
    const half = ITEMS.boxRadius;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `bold ${half * 1.5}px system-ui, sans-serif`;
    state.itemBoxes.forEach((box, i) => {
      const scale = boxScale(box.respawn);
      if (scale === 0) return;
      const t = state.tick / TICK_RATE + i * 0.7;
      ctx.save();
      ctx.translate(box.x, box.y);
      ctx.rotate(Math.sin(t * 1.3) * 0.35);
      ctx.scale(scale * (1 + 0.06 * Math.sin(t * 4)), scale * (1 + 0.06 * Math.sin(t * 4)));
      const fill = ctx.createLinearGradient(-half, -half, half, half);
      fill.addColorStop(0, 'rgba(255, 214, 10, 0.9)');
      fill.addColorStop(0.5, 'rgba(255, 55, 95, 0.9)');
      fill.addColorStop(1, 'rgba(48, 176, 255, 0.9)');
      ctx.fillStyle = fill;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(-half, -half, half * 2, half * 2, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.fillText('?', 0, 1);
      ctx.restore();
    });
    ctx.restore();
  }

  /** Flickering blue exhaust flame behind a boosting car (sprite space: the rear is +y). */
  private drawBoostFlame(secondsLeft: number, rear: number): void {
    const { ctx } = this;
    const { length, width } = boostFlame(secondsLeft);
    const flame = ctx.createLinearGradient(0, rear - 4, 0, rear + length);
    flame.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    flame.addColorStop(0.3, 'rgba(48, 176, 255, 0.9)');
    flame.addColorStop(1, 'rgba(48, 176, 255, 0)');
    ctx.fillStyle = flame;
    ctx.beginPath();
    ctx.moveTo(-width / 2, rear - 4);
    ctx.quadraticCurveTo(-width / 2, rear + length * 0.5, 0, rear + length);
    ctx.quadraticCurveTo(width / 2, rear + length * 0.5, width / 2, rear - 4);
    ctx.closePath();
    ctx.fill();
  }

  private drawDebug(state: GameState): void {
    const { ctx, track } = this;
    const pts = track.centerline.points;
    ctx.strokeStyle = 'rgba(255, 255, 0, 0.8)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.stroke();

    for (const car of state.cars) {
      const p = track.centerline.pointAt(car.s);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
      ctx.beginPath();
      ctx.moveTo(car.x, car.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      ctx.fillStyle = isOnRoad(track, car.x, car.y) ? '#0f0' : '#f00';
      ctx.fillRect(car.x - 3, car.y - 3, 6, 6);
    }
  }

  private drawHud(state: GameState, car: CarState, w: number, h: number, fps: number): void {
    const { ctx, track } = this;
    const panel = this.drawRacePanel(state, car);
    if (this.debug) {
      const lines = [
        `${Math.round(forwardSpeed(car))} px/s${car.onRoad ? '' : '  OFF ROAD'}`,
        `fps ${fps.toFixed(0)}`,
        ...this.debugLines,
      ];
      ctx.font = '14px system-ui, sans-serif';
      const boxWidth = Math.max(...lines.map((l) => ctx.measureText(l).width + 16));
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.fillRect(panel.x, panel.bottom + 8, boxWidth, lines.length * 19 + 8);
      ctx.fillStyle = '#fff';
      lines.forEach((line, i) => ctx.fillText(line, panel.x + 8, panel.bottom + 26 + i * 19));
    }

    this.drawItemSlot(car, w);

    ctx.textAlign = 'center';
    const banner = startBanner(countdownSeconds(state), raceTime(state));
    if (banner) {
      ctx.font = `bold ${Math.round(Math.min(w, h) * 0.22)}px system-ui, sans-serif`;
      ctx.lineWidth = 6;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
      ctx.fillStyle = banner === 'GO!' ? '#34c759' : '#ffcc00';
      ctx.strokeText(banner, w / 2, h * 0.42);
      ctx.fillText(banner, w / 2, h * 0.42);
    }
    if (car.penalty > 0) {
      ctx.font = 'bold 36px system-ui, sans-serif';
      ctx.fillStyle = '#ff9500';
      ctx.fillText('JUMP START!', w / 2, h * 0.6);
    } else if (allAboard(car)) {
      ctx.font = 'bold 36px system-ui, sans-serif';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
      ctx.fillStyle = ITEM_LOOKS.train.color;
      ctx.strokeText('ALL ABOARD!', w / 2, h * 0.6);
      ctx.fillText('ALL ABOARD!', w / 2, h * 0.6);
    } else if (car.reversedTime > 0) {
      ctx.font = 'bold 32px system-ui, sans-serif';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
      ctx.fillStyle = ITEM_LOOKS.reverse.color;
      ctx.strokeText('LEFT ⇄ RIGHT', w / 2, h * 0.6);
      ctx.fillText('LEFT ⇄ RIGHT', w / 2, h * 0.6);
    } else if (car.slowedTime > 0) {
      ctx.font = 'bold 32px system-ui, sans-serif';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
      ctx.fillStyle = ITEM_LOOKS.slow.color;
      ctx.strokeText('SLOWED', w / 2, h * 0.6);
      ctx.fillText('SLOWED', w / 2, h * 0.6);
    } else if (car.finishTick === null && isWrongWay(track, car)) {
      ctx.font = 'bold 48px system-ui, sans-serif';
      ctx.fillStyle = '#ff3b30';
      ctx.fillText('WRONG WAY', w / 2, Math.max(h * 0.25, 150)); // below the item slot
    }
    ctx.textAlign = 'start';
  }

  /**
   * Top-left panel: race position (big), lap x/N, then race, lap and best lap times.
   * Returns where it ends, for anything stacked below it.
   */
  private drawRacePanel(state: GameState, car: CarState): { x: number; bottom: number } {
    const { ctx, track } = this;
    const x = 10;
    const y = 10;
    const pw = 196;
    const ph = 138;
    const pad = 14;
    const times = hudTimes(state, car);
    const pos = position(state, car);
    const lap = Math.min(Math.max(currentLap(track, car), 1), state.laps);

    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x, y, pw, ph, 12);
    ctx.fill();
    ctx.stroke();

    // Position: "2" big, "nd" raised, "/ 6" small; gold when leading
    const num = String(pos);
    const suffix = ordinal(pos).slice(num.length);
    let cx = x + pad;
    const base = y + 50;
    ctx.fillStyle = pos === 1 ? '#ffcc00' : '#fff';
    ctx.font = hudFont(46, 900, true);
    ctx.fillText(num, cx, base);
    cx += ctx.measureText(num).width + 2;
    ctx.font = hudFont(18, 800, true);
    ctx.fillText(suffix, cx, base - 22);
    cx += ctx.measureText(suffix).width + 6;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.font = hudFont(18, 700);
    ctx.fillText(`/ ${state.cars.length}`, cx, base);

    // Lap x/N, right-aligned
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.font = hudFont(12, 700);
    ctx.fillText('LAP', x + pw - pad, y + 24);
    ctx.fillStyle = '#fff';
    ctx.font = hudFont(24, 800);
    ctx.fillText(`${lap}/${state.laps}`, x + pw - pad, base);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.fillRect(x + pad, y + 62, pw - 2 * pad, 1.5);

    const newBest = '#34c759';
    const rows: [string, string, string][] = [
      ['RACE', formatTime(times.race), '#fff'],
      [times.lapLabel, formatTime(times.lap), times.newBest ? newBest : '#fff'],
      ['BEST', times.best === null ? '–:––.––' : formatTime(times.best), times.newBest ? newBest : '#fff'],
    ];
    rows.forEach(([label, value, colour], i) => {
      const ry = y + 86 + i * 22;
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
      ctx.font = hudFont(12, 700);
      ctx.fillText(label, x + pad, ry);
      ctx.textAlign = 'right';
      ctx.fillStyle = colour;
      ctx.font = hudFont(18, 700);
      ctx.fillText(value, x + pw - pad, ry);
    });
    ctx.restore();
    return { x, bottom: y + ph };
  }

  /** Small map of the track, top right, with a dot per car (the local car ringed in white, on top). */
  private drawMinimap(state: GameState, localCar: CarState, w: number, h: number): void {
    const { ctx } = this;
    const box = minimapBox(w, h);
    const { x, y, width, height } = box;
    const map = this.minimapFor(width, height);
    this.mapBox = box;
    ctx.drawImage(map.canvas, x, y, width, height);

    const others = state.cars.filter((c) => c !== localCar);
    for (const car of [...others, localCar]) {
      const own = car === localCar;
      const look = this.carLooks.get(car.id);
      ctx.beginPath();
      ctx.arc(x + car.x * map.fit.scale + map.fit.offsetX, y + car.y * map.fit.scale + map.fit.offsetY, own ? 6 : 4.5, 0, Math.PI * 2);
      ctx.fillStyle = look ? paintOf(look) : '#999';
      ctx.fill();
      ctx.lineWidth = own ? 2.5 : 1.5;
      ctx.strokeStyle = own ? '#fff' : 'rgba(0, 0, 0, 0.75)';
      ctx.stroke();
    }
  }

  /** The minimap background, drawn once per track, surface and size. */
  private minimapFor(width: number, height: number): Minimap {
    const dpr = window.devicePixelRatio || 1;
    const key = `${this.surface}:${width}x${height}@${dpr}`;
    if (this.minimap?.track === this.track && this.minimap.key === key) return this.minimap;
    const canvas = this.minimap?.canvas ?? document.createElement('canvas');
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
    ctx.beginPath();
    ctx.roundRect(0, 0, width, height, 10);
    ctx.fill();
    const fit = fitToBox(this.track.centerline.points, CELL_SIZE / 2, width, height, 8);
    drawTrackShape(ctx, this.track, this.surface, fit);
    this.minimap = { track: this.track, key, canvas, fit };
    return this.minimap;
  }

  /**
   * Item slot, top centre: the held item's icon in a ring, one dot per charge (hollow for
   * used ones) and, while its effect runs, a ring that drains as the time runs out.
   */
  private drawItemSlot(car: CarState, w: number): void {
    const { ctx } = this;
    const view = itemSlot(car);
    const look = view.kind ? ITEM_LOOKS[view.kind] : null;
    const r = 30;
    const cx = w / 2;
    const cy = 12 + r;

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = view.active > 0 && look ? `${look.color}66` : 'rgba(0, 0, 0, 0.45)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = look ? 'rgba(255, 255, 255, 0.75)' : 'rgba(255, 255, 255, 0.25)';
    ctx.stroke();
    if (view.active > 0 && look) {
      // Time left, draining clockwise from the top
      ctx.beginPath();
      ctx.arc(cx, cy, r + 2, -Math.PI / 2, -Math.PI / 2 + view.active * Math.PI * 2);
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.strokeStyle = look.color;
      ctx.stroke();
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (look) {
      ctx.font = '36px system-ui, sans-serif';
      ctx.globalAlpha = view.charges > 0 || view.active > 0 ? 1 : 0.4;
      const img = view.kind ? this.icons.get(view.kind) : undefined;
      if (img?.complete && img.naturalWidth > 0) ctx.drawImage(img, cx - 23, cy - 23, 46, 46);
      else ctx.fillText(look.icon, cx, cy + 1);
      ctx.globalAlpha = 1;

      // One dot per charge the item came with: filled = left, hollow = used
      const total = view.kind ? ITEMS.charges[view.kind] : 0;
      const gap = 14;
      for (let i = 0; i < total; i++) {
        ctx.beginPath();
        ctx.arc(cx + (i - (total - 1) / 2) * gap, cy + r + 12, 4.5, 0, Math.PI * 2);
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
        ctx.fillStyle = look.color;
        if (i < view.charges) ctx.fill();
        ctx.stroke();
      }
      if (this.itemKey && view.charges > 0 && view.active === 0) {
        ctx.font = '12px system-ui, sans-serif';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.fillText(this.itemKey, cx, cy + r + 28);
      }
    }
    ctx.restore();
  }

  /** A car sprite driving to the right, centred on (cx, cy), as wide as the others (like on the track). */
  private drawCarSideways(sprite: string, cx: number, cy: number): void {
    const { ctx } = this;
    const frame = this.vehicles.frame(sprite);
    const { w, h } = carDrawSize(frame, RESULTS_CAR_WIDTH);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI / 2);
    this.vehicles.draw(ctx, sprite, -w / 2, -h / 2, w, h);
    ctx.restore();
  }

  private drawResults(state: GameState, localCar: CarState, w: number, h: number): void {
    const { ctx } = this;
    const rows = standings(state);
    const rowH = 32;
    const pw = Math.min(360, w - 32);
    const ph = 70 + rows.length * rowH + 50;
    const x = (w - pw) / 2;
    const y = Math.max(16, (h - ph) / 2 - 30);

    ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
    ctx.fillRect(x, y, pw, ph);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 28px system-ui, sans-serif';
    ctx.fillText(state.phase === 'finished' ? 'Results' : 'Finished!', w / 2, y + 42);

    ctx.font = '20px system-ui, sans-serif';
    rows.forEach((car, i) => {
      const ry = y + 80 + i * rowH;
      ctx.fillStyle = car === localCar ? '#ffcc00' : '#fff';
      ctx.textAlign = 'left';
      ctx.fillText(ordinal(i + 1), x + 20, ry);
      const look = this.carLooks.get(car.id);
      if (look) this.drawCarSideways(look.sprite, x + 90, ry - 7);
      ctx.fillText(look?.name ?? car.id, x + 118, ry);
      ctx.textAlign = 'right';
      const time = car.finishTick !== null ? formatTime(raceTime(state, car)) : state.phase === 'finished' ? 'DNF' : '…';
      ctx.fillText(time, x + pw - 20, ry);
    });
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.font = '16px system-ui, sans-serif';
    ctx.fillText('R = race again   Esc = menu', w / 2, y + ph - 18);
    ctx.textAlign = 'start';
  }
}

/** The results panel is up once the local car is home (or the race was called). */
export function showResults(state: GameState, localCar: CarState): boolean {
  return localCar.finishTick !== null || state.phase === 'finished';
}

/** One piece of the pre-rendered map; `rect` is where it sits in the map, in art px. */
interface MapChunk {
  rect: Rect;
  canvas: HTMLCanvasElement;
}

/**
 * Draw the whole static map once, at the art's own resolution (keeps the canvases small,
 * which matters on iOS); each frame then scales up only the visible part. Split into pieces,
 * since iOS draws garbage from a canvas over 16.7 Mpx and a whole map can be bigger.
 */
function renderMap(track: Track, atlas: Atlas, surface: Surface = 'asphalt'): MapChunk[] {
  return chunkRects(track.cols * ART_TILE, track.rows * ART_TILE).map((rect) => {
    const canvas = document.createElement('canvas');
    canvas.width = rect.w;
    canvas.height = rect.h;
    const ctx = canvas.getContext('2d')!;
    ctx.translate(-rect.x, -rect.y);
    const col0 = Math.floor(rect.x / ART_TILE);
    const row0 = Math.floor(rect.y / ART_TILE);
    const col1 = Math.min(track.cols, Math.ceil((rect.x + rect.w) / ART_TILE));
    const row1 = Math.min(track.rows, Math.ceil((rect.y + rect.h) / ART_TILE));
    for (let row = row0; row < row1; row++) {
      for (let col = col0; col < col1; col++) {
        const x = col * ART_TILE;
        const y = row * ART_TILE;
        atlas.draw(ctx, grassFrame(col, row), x, y);
        const tile = tileAt(track, col, row);
        if (tile) atlas.draw(ctx, roadFrame(tile, surface), x, y);
      }
    }
    return { rect, canvas };
  });
}

/** Give a map's canvas memory back now: iOS caps it in total and the GC can be slow to. */
function freeMap(map: readonly MapChunk[]): void {
  for (const { canvas } of map) canvas.width = canvas.height = 0;
}
