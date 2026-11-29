import { describe, expect, it } from 'vitest';
import { interpolateCars, lerpAngle, poses } from '../src/render/interpolate';
import type { CarState } from '../src/sim/types';

const car = (id: string, x: number, y: number, angle: number): CarState => ({ id, x, y, angle }) as CarState;

describe('lerpAngle', () => {
  it('blends between two angles', () => {
    expect(lerpAngle(0, 1, 0.25)).toBeCloseTo(0.25);
  });

  it('goes the short way round across ±π', () => {
    const a = Math.PI - 0.1;
    const b = -Math.PI + 0.1;
    expect(lerpAngle(a, b, 0.5)).toBeCloseTo(Math.PI);
  });
});

describe('interpolateCars', () => {
  const before = poses([car('a', 0, 0, 0), car('b', 10, 10, 1)]);
  const now = [car('a', 6, -4, 0.2), car('b', 10, 10, 1)];

  it('draws cars part way from the previous tick to the latest one', () => {
    const [a] = interpolateCars(before, now, 0.5);
    expect(a).toMatchObject({ id: 'a', x: 3, y: -2 });
    expect(a!.angle).toBeCloseTo(0.1);
  });

  it('is the previous pose at 0 and the latest at 1 (clamped beyond)', () => {
    expect(interpolateCars(before, now, 0)[0]).toMatchObject({ x: 0, y: 0, angle: 0 });
    expect(interpolateCars(before, now, 1.5)[0]).toMatchObject({ x: 6, y: -4, angle: 0.2 });
  });

  it('leaves the sim state alone', () => {
    interpolateCars(before, now, 0.5);
    expect(now[0]).toMatchObject({ x: 6, y: -4 });
  });

  it('does not smooth cars that are new or jumped (a new grid)', () => {
    const [a, c] = interpolateCars(before, [car('a', 500, 0, 0), car('c', 7, 7, 0)], 0.5);
    expect(a).toMatchObject({ x: 500, y: 0 });
    expect(c).toMatchObject({ x: 7, y: 7 });
  });
});
