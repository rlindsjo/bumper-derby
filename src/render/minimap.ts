import type { Point } from '../sim/centerline';
import { CELL_SIZE, type Track } from '../sim/track';
import type { Surface } from '../tracks/tracks';

/** Maps world px into a box: screen = world * scale + offset. */
export interface Fit {
  scale: number;
  offsetX: number;
  offsetY: number;
}

/**
 * Scales a closed line (plus `margin` world px around it, e.g. half the road width) to fit
 * a width × height box with `padding` screen px to spare, keeping the aspect ratio, centred.
 */
export function fitToBox(points: readonly Point[], margin: number, width: number, height: number, padding: number): Fit {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(...xs) - margin;
  const minY = Math.min(...ys) - margin;
  const w = Math.max(...xs) + margin - minX;
  const h = Math.max(...ys) + margin - minY;
  const scale = Math.max(0, Math.min((width - 2 * padding) / w, (height - 2 * padding) / h));
  return {
    scale,
    offsetX: (width - w * scale) / 2 - minX * scale,
    offsetY: (height - h * scale) / 2 - minY * scale,
  };
}

const ROAD_COLOURS: Record<Surface, string> = { asphalt: '#6b6b6b', dirt: '#a0703c', sand: '#d9b97a' };

/** Miniature of the whole track: road on grass, white start line, arrow for the race direction. */
export function drawTrackPreview(canvas: HTMLCanvasElement, track: Track, surface: Surface): void {
  const dpr = window.devicePixelRatio || 1;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (width === 0 || height === 0) return; // hidden: drawn again when shown
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  drawTrackShape(ctx, track, surface, fitToBox(track.centerline.points, CELL_SIZE / 2, width, height, 4));
}

/** Track as a fat line (kerbs, road), with start line and direction arrow, mapped through `fit`. */
export function drawTrackShape(ctx: CanvasRenderingContext2D, track: Track, surface: Surface, fit: Fit): void {
  const points = track.centerline.points;
  const at = (p: Point): Point => ({ x: p.x * fit.scale + fit.offsetX, y: p.y * fit.scale + fit.offsetY });
  const road = CELL_SIZE * fit.scale;
  ctx.beginPath();
  for (const [i, p] of points.map(at).entries()) (i === 0 ? ctx.moveTo : ctx.lineTo).call(ctx, p.x, p.y);
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#e8e8e8'; // kerbs
  ctx.lineWidth = road;
  ctx.stroke();
  ctx.strokeStyle = ROAD_COLOURS[surface];
  ctx.lineWidth = road * 0.8;
  ctx.stroke();

  // Start line across the road, and an arrow just past it in race direction
  const s = at(track.start);
  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.rotate(track.start.angle);
  const m = Math.max(road, 14); // readable even on a tiny map
  ctx.fillStyle = '#fff';
  ctx.fillRect(-road * 0.08, -road * 0.4, road * 0.16, road * 0.8);
  ctx.fillStyle = '#ffcc00';
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(m * 0.7, 0);
  ctx.lineTo(m * 0.2, -m * 0.3);
  ctx.lineTo(m * 0.2, m * 0.3);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/** Screen box (CSS px) of the in-race minimap: top-right corner, sized to the screen. */
export interface MapBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function minimapBox(screenWidth: number, screenHeight: number): MapBox {
  const width = Math.round(Math.min(200, screenWidth * 0.24));
  const height = Math.round(Math.min(130, screenHeight * 0.28));
  return { x: screenWidth - width - 10, y: 10, width, height };
}

export function inBox(box: MapBox, x: number, y: number): boolean {
  return x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
}
