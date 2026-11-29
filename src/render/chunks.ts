/** A rectangle in map (art) pixels. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Largest side of one pre-rendered map piece. iOS Safari refuses canvases over 16,777,216 px
 * (4096²) and then draws garbage, and a whole map can be bigger (Classic is 6144 × 3072).
 */
export const CHUNK_SIZE = 2048;

/**
 * Extra px each piece reaches into its right and lower neighbours. Pieces are drawn scaled to
 * fractional screen px; overlapping identical pixels keeps the background from showing as a
 * hairline seam where two pieces meet.
 */
export const CHUNK_OVERLAP = 4;

/** Splits a width × height map into pieces of at most `size` (+ `overlap`) px a side, row by row. */
export function chunkRects(width: number, height: number, size = CHUNK_SIZE, overlap = CHUNK_OVERLAP): Rect[] {
  const rects: Rect[] = [];
  for (let y = 0; y < height; y += size) {
    for (let x = 0; x < width; x += size) {
      rects.push({ x, y, w: Math.min(size + overlap, width - x), h: Math.min(size + overlap, height - y) });
    }
  }
  return rects;
}

/** Overlap of two rectangles, or null when they don't overlap. */
export function intersect(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const w = Math.min(a.x + a.w, b.x + b.w) - x;
  const h = Math.min(a.y + a.h, b.y + b.h) - y;
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}
