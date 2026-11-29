import { describe, expect, it } from 'vitest';
import { clampView } from '../src/render/camera';

describe('clampView', () => {
  it('follows freely away from the edges', () => {
    expect(clampView(1000, 800, 3000)).toBe(1000);
  });

  it('stops at the near and far edge of the map', () => {
    expect(clampView(100, 800, 3000)).toBe(400);
    expect(clampView(-50, 800, 3000)).toBe(400);
    expect(clampView(2900, 800, 3000)).toBe(2600);
  });

  it('centres a map smaller than the view', () => {
    expect(clampView(100, 3000, 2000)).toBe(1000);
  });
});
