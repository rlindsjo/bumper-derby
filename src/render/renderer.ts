import { TICK_RATE, countdownSeconds, currentLap, isWrongWay, position, raceTime, standings } from '../sim/game';
import { TILE_SIZE, isOnRoad, tileAt, type Track } from '../sim/track';
import type { Surface } from '../tracks/tracks';
import { forwardSpeed, type CarState, type GameState, type ItemKind } from '../sim/types';
import type { Atlas } from './atlas';
import { carDrawSize, type CarLook } from './cars';
import { clampView, type Camera } from './camera';
import { Effects } from './effects';
import { formatTime, ordinal, startBanner } from './format';
import { ITEM_LOOKS, boostFlame, boxScale, crackle, gooBlobs, itemSlot, reverseArrows, svgDataUrl } from './items';
import { ITEMS } from '../sim/items';
import { ART_TILE, grassFrame, roadFrame } from './tiles';
import { chunkRects, intersect, type Rect } from './chunks';

export class Renderer {
  private readonly ctx: CanvasRenderingContext2D;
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
    private readonly canvas: HTMLCanvasElement,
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
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  /** Switch to another track or road surface (pre-renders its map). */
  setTrack(track: Track, surface: Surface): void {
    if (track === this.track && surface === this.surface) return;
    this.track = track;
    this.surface = surface;
    freeMap(this.map);
    this.map = renderMap(track, this.atlas, surface);
  }

  private resize(): void {
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(this.canvas.clientWidth * dpr);
    this.canvas.height = Math.round(this.canvas.clientHeight * dpr);
  }

  /** World px per CSS px: 1 on a desktop, zoomed out on small (phone) screens. */
  private zoom(): number {
    return Math.min(1, Math.max(0.5, Math.min(this.canvas.clientWidth, this.canvas.clientHeight) / 700));
  }

  draw(state: GameState, camera: Camera, localCar: CarState, fps: number): void {
    const { ctx } = this;
    const dpr = window.devicePixelRatio || 1;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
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
    this.drawItemBoxes(state);

    for (const car of state.cars) this.drawCar(car);
    this.effects.drawOver(ctx);

    // Screen space
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!this.hud) return;
    this.drawHud(state, localCar, w, h, fps);
    if (showResults(state, localCar)) this.drawResults(state, localCar, w, h);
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
    if (look) this.vehicles.draw(ctx, look.sprite, -size.w / 2, -size.h / 2, size.w, size.h);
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
    const lap = Math.min(Math.max(currentLap(track, car), 1), state.laps);
    const lines = [
      `${ordinal(position(state, car))} / ${state.cars.length}    Lap ${lap} / ${state.laps}`,
      formatTime(raceTime(state, car)),
      `${Math.round(forwardSpeed(car))} px/s${car.onRoad ? '' : '  OFF ROAD'}`,
      `fps ${fps.toFixed(0)}   G = debug`,
      ...(this.debug ? this.debugLines : []),
    ];
    ctx.font = '16px system-ui, sans-serif';
    const boxWidth = Math.max(210, ...lines.map((l) => ctx.measureText(l).width + 16));
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.fillRect(8, 8, boxWidth, lines.length * 22 + 10);
    ctx.fillStyle = '#fff';
    lines.forEach((line, i) => ctx.fillText(line, 16, 30 + i * 22));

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
      ctx.fillText(`${ordinal(i + 1)}  ${this.carLooks.get(car.id)?.name ?? car.id}`, x + 20, ry);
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
