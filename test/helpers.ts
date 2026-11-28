import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { roadFrame } from '../src/render/tiles';
import { MASK_RES, TILE_SHAPES, parseTrack, type SurfaceMasks, type Track, type TileShape } from '../src/sim/track';
import { TRACK_1 } from '../src/tracks/tracks';

const assets = (name: string): string => fileURLToPath(new URL(`../public/assets/${name}`, import.meta.url));

let cached: SurfaceMasks | undefined;

/**
 * Same surface masks as the game builds in the browser (render/tiles.ts buildSurfaceMasks),
 * but read with pngjs so tests run in Node against the real tile art.
 */
export function realSurfaceMasks(): SurfaceMasks {
  if (cached) return cached;
  const sheet = PNG.sync.read(readFileSync(assets('spritesheet_tiles.png')));
  const xml = readFileSync(assets('spritesheet_tiles.xml'), 'utf8');
  const frames = new Map(
    [...xml.matchAll(/name="([^"]+)\.png" x="(\d+)" y="(\d+)"/g)].map((m) => [m[1]!, { x: Number(m[2]), y: Number(m[3]) }]),
  );
  const cell = 128 / MASK_RES;
  const masks = {} as Record<TileShape, Uint8Array>;
  for (const shape of TILE_SHAPES) {
    const f = frames.get(roadFrame({ shape, finish: false, finishAxis: 'EW' }))!;
    const mask = new Uint8Array(MASK_RES * MASK_RES);
    for (let my = 0; my < MASK_RES; my++) {
      for (let mx = 0; mx < MASK_RES; mx++) {
        const px = f.x + Math.floor(mx * cell + cell / 2);
        const py = f.y + Math.floor(my * cell + cell / 2);
        mask[my * MASK_RES + mx] = sheet.data[(py * sheet.width + px) * 4 + 3]! > 128 ? 1 : 0;
      }
    }
    masks[shape] = mask;
  }
  cached = masks;
  return masks;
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
