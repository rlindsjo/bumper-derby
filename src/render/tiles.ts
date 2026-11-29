import { MASK_RES, TILE_SHAPES, type RoadTile, type SurfaceMasks, type TileShape } from '../sim/track';
import type { Surface } from '../tracks/tracks';
import type { Atlas } from './atlas';

/** Size of a tile in the Kenney sprite sheet. */
export const ART_TILE = 128;

type Frames = Record<TileShape, number>;
type FinishFrames = Record<'NS' | 'EW', Partial<Record<TileShape, number>>>;

/**
 * Kenney Racing Pack frame number per tile shape and surface. The dirt and sand sets have the
 * same pieces as asphalt but in a different order in the sheet (matched by shape and kerb
 * pixels; test/tiles.test.ts checks they line up).
 */
const ROAD_FRAMES: Record<Surface, Frames> = {
  asphalt: {
    plain: 22,
    kerbN: 4, kerbE: 23, kerbS: 40, kerbW: 21,
    innerNW: 46, innerNE: 45, innerSE: 27, innerSW: 28,
    outerNW: 6, outerNE: 7, outerSE: 25, outerSW: 24,
    narrowNS: 2, narrowWE: 1,
    tightNW: 3, tightNE: 5, tightSE: 41, tightSW: 39,
    arcNW: 8, arcNE: 11, arcSE: 65, arcSW: 62,
    arcNWN: 9, arcNWW: 26, arcNEN: 10, arcNEE: 29, arcSES: 64, arcSEE: 47, arcSWS: 63, arcSWW: 44,
  },
  dirt: {
    plain: 21,
    kerbN: 3, kerbE: 22, kerbS: 39, kerbW: 20,
    innerNW: 45, innerNE: 44, innerSE: 26, innerSW: 27,
    outerNW: 5, outerNE: 6, outerSE: 24, outerSW: 23,
    narrowNS: 1, narrowWE: 90,
    tightNW: 2, tightNE: 4, tightSE: 40, tightSW: 38,
    arcNW: 7, arcNE: 10, arcSE: 64, arcSW: 61,
    arcNWN: 8, arcNWW: 25, arcNEN: 9, arcNEE: 28, arcSES: 63, arcSEE: 46, arcSWS: 62, arcSWW: 43,
  },
  sand: {
    plain: 18,
    kerbN: 90, kerbE: 19, kerbS: 36, kerbW: 17,
    innerNW: 42, innerNE: 41, innerSE: 23, innerSW: 24,
    outerNW: 2, outerNE: 3, outerSE: 21, outerSW: 20,
    narrowNS: 88, narrowWE: 87,
    tightNW: 89, tightNE: 1, tightSE: 37, tightSW: 35,
    arcNW: 4, arcNE: 7, arcSE: 61, arcSW: 58,
    arcNWN: 5, arcNWW: 22, arcNEN: 6, arcNEE: 25, arcSES: 60, arcSEE: 43, arcSWS: 59, arcSWW: 40,
  },
};

/**
 * Start/finish line frames. A north-south road has a horizontal checkered band
 * (asphalt 69/70/71 = kerb W / none / kerb E); an east-west road a vertical one
 * (87/88/89 = kerb N / none / kerb S); 42/43 are the 1-tile wide versions.
 */
const FINISH_FRAMES: Record<Surface, FinishFrames> = {
  asphalt: {
    NS: { kerbW: 69, plain: 70, kerbE: 71, narrowWE: 42 },
    EW: { kerbN: 87, plain: 88, kerbS: 89, narrowNS: 43 },
  },
  dirt: {
    NS: { kerbW: 68, plain: 69, kerbE: 70, narrowWE: 41 },
    EW: { kerbN: 86, plain: 87, kerbS: 88, narrowNS: 42 },
  },
  sand: {
    NS: { kerbW: 65, plain: 66, kerbE: 67, narrowWE: 38 },
    EW: { kerbN: 83, plain: 84, kerbS: 85, narrowNS: 39 },
  },
};

const GRASS_FRAMES = ['land_grass04', 'land_grass11'];

export function roadFrame(tile: RoadTile, surface: Surface = 'asphalt'): string {
  const n = (tile.finish ? FINISH_FRAMES[surface][tile.finishAxis][tile.shape] : undefined) ?? ROAD_FRAMES[surface][tile.shape];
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
