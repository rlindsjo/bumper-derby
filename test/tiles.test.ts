import { describe, expect, it } from 'vitest';
import { roadFrame } from '../src/render/tiles';
import { TILE_SHAPES, type RoadTile } from '../src/sim/track';
import type { Surface } from '../src/tracks/tracks';
import { frameMask, framePixel } from './helpers';

const SURFACES: Surface[] = ['dirt', 'sand'];
const plain = (shape: RoadTile['shape']): RoadTile => ({ shape, finish: false, finishAxis: 'EW' });

/**
 * Per sample point: 0 = grass (transparent), 1 = road surface, 2 = anything else (kerb, line).
 * Matches pieces across surfaces even though their colours differ.
 */
function layout(frame: string, surface: Surface): number[] {
  const road = framePixel(roadFrame(plain('plain'), surface), 64, 64);
  const out: number[] = [];
  for (let y = 2; y < 128; y += 4) {
    for (let x = 2; x < 128; x += 4) {
      const p = framePixel(frame, x, y);
      const d = Math.abs(p[0] - road[0]) + Math.abs(p[1] - road[1]) + Math.abs(p[2] - road[2]);
      out.push(p[3] < 128 ? 0 : d < 40 ? 1 : 2);
    }
  }
  return out;
}

function mismatches(a: readonly number[], b: readonly number[]): number {
  return a.reduce((n, v, i) => n + (v === b[i] ? 0 : 1), 0);
}

describe('road surfaces', () => {
  it.each(SURFACES)('%s pieces have the same drivable shape and kerbs as asphalt', (surface) => {
    for (const shape of TILE_SHAPES) {
      const tiles: RoadTile[] = [plain(shape), { shape, finish: true, finishAxis: 'NS' }, { shape, finish: true, finishAxis: 'EW' }];
      for (const tile of tiles) {
        const asphalt = roadFrame(tile);
        const other = roadFrame(tile, surface);
        // The sim only knows the asphalt masks, so the drivable area must be identical
        expect(frameMask(other), `${other} vs ${asphalt}`).toEqual(frameMask(asphalt));
        // And the kerbs (and finish line) in the same places; a few anti-aliased edge pixels may differ
        expect(mismatches(layout(other, surface), layout(asphalt, 'asphalt')), `${other} vs ${asphalt}`).toBeLessThan(4);
      }
    }
  });
});
