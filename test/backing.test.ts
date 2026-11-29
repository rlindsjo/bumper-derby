import { describe, expect, it } from 'vitest';
import { MAX_CANVAS_SCALE, backingSize } from '../src/render/backing';

describe('backingSize', () => {
  it('uses the device pixel ratio up to the cap', () => {
    expect(backingSize(800, 400, 2)).toEqual({ width: 1600, height: 800, scale: 2 });
    expect(backingSize(800, 400, 1.5)).toEqual({ width: 1200, height: 600, scale: 1.5 });
  });

  it('caps phone ratios of 3 so the canvas stays small', () => {
    expect(MAX_CANVAS_SCALE).toBe(2);
    expect(backingSize(874, 402, 3)).toEqual({ width: 1748, height: 804, scale: 2 });
  });

  it('falls back to 1 for a missing or tiny ratio', () => {
    expect(backingSize(100, 50, 0).scale).toBe(1);
    expect(backingSize(100, 50, 0.5).scale).toBe(1);
  });
});
