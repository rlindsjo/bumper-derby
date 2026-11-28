import { MASK_RES, TILE_SHAPES, type RoadTile, type SurfaceMasks, type TileShape } from '../sim/track';
import type { Atlas } from './atlas';

/** Size of a tile in the Kenney sprite sheet. */
export const ART_TILE = 128;

/** Kenney Racing Pack frame number per tile shape. Swap the prefix for dirt/sand roads. */
const ROAD_FRAMES: Record<TileShape, number> = {
  plain: 22,
  kerbN: 4, kerbE: 23, kerbS: 40, kerbW: 21,
  innerNW: 46, innerNE: 45, innerSE: 27, innerSW: 28,
  outerNW: 6, outerNE: 7, outerSE: 25, outerSW: 24,
  narrowNS: 2, narrowWE: 1,
  tightNW: 3, tightNE: 5, tightSE: 41, tightSW: 39,
};

/**
 * Start/finish line frames. A north-south road has a horizontal checkered band
 * (69/70/71 = kerb W / none / kerb E); an east-west road a vertical one
 * (87/88/89 = kerb N / none / kerb S). 42/43 are the 1-tile wide versions.
 */
const FINISH_FRAMES: Record<'NS' | 'EW', Partial<Record<TileShape, number>>> = {
  NS: { kerbW: 69, plain: 70, kerbE: 71, narrowWE: 42 },
  EW: { kerbN: 87, plain: 88, kerbS: 89, narrowNS: 43 },
};

const GRASS_FRAMES = ['land_grass04', 'land_grass11'];

export function roadFrame(tile: RoadTile, surface = 'asphalt'): string {
  const n = (tile.finish ? FINISH_FRAMES[tile.finishAxis][tile.shape] : undefined) ?? ROAD_FRAMES[tile.shape];
  return `road_${surface}${String(n).padStart(2, '0')}`;
}

export function grassFrame(col: number, row: number): string {
  // Cheap deterministic hash so the grass varies but stays the same every load
  const h = ((col * 73856093) ^ (row * 19349663)) >>> 0;
  return GRASS_FRAMES[h % GRASS_FRAMES.length]!;
}

/**
 * Drivable area of each tile shape, read from the tile art's alpha channel.
 * Tiles are drawn 1:1 at integer positions and sampled at single pixels, so the
 * result is the exact PNG alpha and identical in every browser.
 */
export function buildSurfaceMasks(atlas: Atlas): SurfaceMasks {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = ART_TILE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const cell = ART_TILE / MASK_RES; // art px per mask cell

  const masks = {} as Record<TileShape, Uint8Array>;
  for (const shape of TILE_SHAPES) {
    ctx.clearRect(0, 0, ART_TILE, ART_TILE);
    atlas.draw(ctx, roadFrame({ shape, finish: false, finishAxis: 'EW' }), 0, 0);
    const { data } = ctx.getImageData(0, 0, ART_TILE, ART_TILE);
    const mask = new Uint8Array(MASK_RES * MASK_RES);
    for (let my = 0; my < MASK_RES; my++) {
      for (let mx = 0; mx < MASK_RES; mx++) {
        const px = Math.floor(mx * cell + cell / 2);
        const py = Math.floor(my * cell + cell / 2);
        mask[my * MASK_RES + mx] = data[(py * ART_TILE + px) * 4 + 3]! > 128 ? 1 : 0;
      }
    }
    masks[shape] = mask;
  }
  return masks;
}
