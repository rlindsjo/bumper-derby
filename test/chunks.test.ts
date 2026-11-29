import { describe, expect, it } from 'vitest';
import { CHUNK_OVERLAP, CHUNK_SIZE, chunkRects, intersect } from '../src/render/chunks';
import { ROAD_WIDTH } from '../src/sim/track';
import { TRACKS } from '../src/tracks/tracks';
import { ART_TILE } from '../src/render/tiles';

const IOS_MAX_AREA = 16_777_216;

/** Size of a track's whole map in art px. */
function mapSize(map: readonly string[]): [number, number] {
  return [map[0]!.length * ROAD_WIDTH * ART_TILE, map.length * ROAD_WIDTH * ART_TILE];
}

describe('chunkRects', () => {
  it('keeps every piece of every track under the iOS canvas limit', () => {
    for (const def of TRACKS) {
      for (const r of chunkRects(...mapSize(def.map))) {
        expect(r.w * r.h).toBeLessThanOrEqual(IOS_MAX_AREA);
        expect(Math.max(r.w, r.h)).toBeLessThanOrEqual(CHUNK_SIZE + CHUNK_OVERLAP);
      }
    }
  });

  it('splits a map too big for one iOS canvas', () => {
    expect(chunkRects(6144, 3072)).toHaveLength(6);
  });

  it('keeps every whole track map well under the iOS canvas limit too', () => {
    for (const def of TRACKS) {
      const [w, h] = mapSize(def.map);
      expect(w * h, def.name).toBeLessThanOrEqual(0.9 * IOS_MAX_AREA);
    }
  });

  it('covers the whole map without reaching past it', () => {
    const [w, h] = [5000, 2100];
    const rects = chunkRects(w, h);
    for (const r of rects) {
      expect(r.x + r.w).toBeLessThanOrEqual(w);
      expect(r.y + r.h).toBeLessThanOrEqual(h);
    }
    for (const [x, y] of [[0, 0], [w - 1, h - 1], [2047, 2047], [2048, 2048], [4095, 10]]) {
      expect(rects.some((r) => x! >= r.x && x! < r.x + r.w && y! >= r.y && y! < r.y + r.h)).toBe(true);
    }
  });

  it('overlaps neighbours so no seam shows between them', () => {
    const [a, b] = chunkRects(3000, 100);
    expect(a!.x + a!.w).toBe(b!.x + CHUNK_OVERLAP);
  });

  it('gives a small map a single piece', () => {
    expect(chunkRects(1536, 896)).toEqual([{ x: 0, y: 0, w: 1536, h: 896 }]);
  });
});

describe('intersect', () => {
  it('returns the overlap', () => {
    expect(intersect({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 8, w: 10, h: 10 })).toEqual({ x: 5, y: 8, w: 5, h: 2 });
  });

  it('returns null for rectangles that only touch or are apart', () => {
    expect(intersect({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 5, h: 5 })).toBeNull();
    expect(intersect({ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: 20, w: 5, h: 5 })).toBeNull();
  });
});
