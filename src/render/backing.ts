/**
 * Most device px per CSS px for the full-screen game canvas. Phones report 3, which makes
 * the canvas 2.25× the pixels of 2 for no visible gain in a moving game, and iOS shows
 * stale garbage in parts of very large canvases.
 */
export const MAX_CANVAS_SCALE = 2;

/** Backing-store size for a canvas shown at cssW × cssH, and the scale from CSS px to it. */
export function backingSize(
  cssW: number,
  cssH: number,
  devicePixelRatio: number,
  max = MAX_CANVAS_SCALE,
): { width: number; height: number; scale: number } {
  const scale = Math.min(Math.max(devicePixelRatio || 1, 1), max);
  return { width: Math.round(cssW * scale), height: Math.round(cssH * scale), scale };
}
