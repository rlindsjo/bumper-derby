import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { roadFrame } from '../src/render/tiles';
import { MASK_RES, TILE_SHAPES, parseTrack, type SurfaceMasks, type Track, type TileShape } from '../src/sim/track';
import { TRACK_1 } from '../src/tracks/tracks';

const assets = (name: string): string => fileURLToPath(new URL(`../public/assets/${name}`, import.meta.url));

let sheet: { png: PNG; frames: Map<string, { x: number; y: number }> } | undefined;

/** The Kenney tile sheet and its frame positions, read with pngjs. */
export function tileSheet(): NonNullable<typeof sheet> {
  if (sheet) return sheet;
  const png = PNG.sync.read(readFileSync(assets('spritesheet_tiles.png')));
  const xml = readFileSync(assets('spritesheet_tiles.xml'), 'utf8');
  const frames = new Map(
    [...xml.matchAll(/name="([^"]+)\.png" x="(\d+)" y="(\d+)"/g)].map((m) => [m[1]!, { x: Number(m[2]), y: Number(m[3]) }]),
  );
  return (sheet = { png, frames });
}

/** RGBA of one pixel of a frame (x, y in 0..127). */
export function framePixel(frame: string, x: number, y: number): [number, number, number, number] {
  const { png, frames } = tileSheet();
  const f = frames.get(frame);
  if (!f) throw new Error(`No frame ${frame}`);
  const i = ((f.y + y) * png.width + f.x + x) * 4;
  return [png.data[i]!, png.data[i + 1]!, png.data[i + 2]!, png.data[i + 3]!];
}

/** Drivable cells of a frame at MASK_RES, sampled like render/tiles.ts buildSurfaceMasks. */
export function frameMask(frame: string): Uint8Array {
  const cell = 128 / MASK_RES;
  const mask = new Uint8Array(MASK_RES * MASK_RES);
  for (let my = 0; my < MASK_RES; my++) {
    for (let mx = 0; mx < MASK_RES; mx++) {
      const a = framePixel(frame, Math.floor(mx * cell + cell / 2), Math.floor(my * cell + cell / 2))[3];
      mask[my * MASK_RES + mx] = a > 128 ? 1 : 0;
    }
  }
  return mask;
}

let cached: SurfaceMasks | undefined;

/**
 * Same surface masks as the game builds in the browser (render/tiles.ts buildSurfaceMasks),
 * but read with pngjs so tests run in Node against the real tile art.
 */
export function realSurfaceMasks(): SurfaceMasks {
  if (cached) return cached;
  const masks = {} as Record<TileShape, Uint8Array>;
  for (const shape of TILE_SHAPES) masks[shape] = frameMask(roadFrame({ shape, finish: false, finishAxis: 'EW' }));
  return (cached = masks);
}

export function track1(): Track {
  return parseTrack(TRACK_1, realSurfaceMasks());
}

/** Small closed loop: 4 × 3 cells of road around a block of grass. */
export const SMALL_LOOP = [
  '......',
  '.####.',
  '.#..#.',
  '.#>##.',
  '......',
];
