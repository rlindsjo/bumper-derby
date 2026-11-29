import { describe, expect, it } from 'vitest';
import { fitToBox, inBox, minimapBox } from '../src/render/minimap';

const square = [
  { x: 100, y: 100 },
  { x: 300, y: 100 },
  { x: 300, y: 200 },
  { x: 100, y: 200 },
];
const toScreen = (f: ReturnType<typeof fitToBox>, x: number, y: number) => ({
  x: x * f.scale + f.offsetX,
  y: y * f.scale + f.offsetY,
});

describe('fitToBox', () => {
  it('fills the limiting side, keeps the aspect ratio and centres the other', () => {
    // 200 × 100 world (plus 0 margin) into 100 × 100 with 10 px padding: width limits, scale 0.4
    const f = fitToBox(square, 0, 100, 100, 10);
    expect(f.scale).toBeCloseTo(0.4);
    expect(toScreen(f, 100, 100)).toEqual({ x: expect.closeTo(10), y: expect.closeTo(30) });
    expect(toScreen(f, 300, 200)).toEqual({ x: expect.closeTo(90), y: expect.closeTo(70) });
  });

  it('leaves room for the margin around the line', () => {
    // With 50 px margin the world box is 300 × 200; into 150 × 150 without padding: scale 0.5
    const f = fitToBox(square, 50, 150, 150, 0);
    expect(f.scale).toBeCloseTo(0.5);
    expect(toScreen(f, 50, 50)).toEqual({ x: expect.closeTo(0), y: expect.closeTo(25) });
  });

  it('never flips the track in a box smaller than the padding', () => {
    expect(fitToBox(square, 0, 4, 4, 10).scale).toBe(0);
  });
});

describe('minimapBox', () => {
  it('sits in the top-right corner, capped in size on big screens', () => {
    expect(minimapBox(1920, 1080)).toEqual({ x: 1710, y: 10, width: 200, height: 130 });
  });

  it('shrinks with small screens', () => {
    const box = minimapBox(400, 300);
    expect(box).toEqual({ x: 294, y: 10, width: 96, height: 84 });
  });

  it('hit-tests taps inside it only', () => {
    const box = minimapBox(1920, 1080);
    expect(inBox(box, 1800, 50)).toBe(true);
    expect(inBox(box, 1700, 50)).toBe(false);
    expect(inBox(box, 1800, 150)).toBe(false);
  });
});
