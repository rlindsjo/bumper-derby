import { describe, expect, it } from 'vitest';
import { SNAP_DISTANCE, Smoothing, shiftPoses } from '../src/render/smoothing';
import type { CarState } from '../src/sim/types';

const car = (id: string, x: number, y: number, angle = 0): CarState => ({ id, x, y, angle }) as CarState;

describe('Smoothing', () => {
  it('draws a corrected car where it was, then fades the jump out in about 0.1 s', () => {
    const s = new Smoothing();
    s.add(new Map([['a', { x: 10, y: -4, angle: 0.2 }]]));
    const [a, b] = s.apply([car('a', 100, 100), car('b', 0, 0)]);
    expect(a).toMatchObject({ x: 110, y: 96, angle: 0.2 });
    expect(b).toMatchObject({ x: 0, y: 0 });
    s.update(0.1);
    const [later] = s.apply([car('a', 100, 100)]);
    expect(later!.x - 100).toBeGreaterThan(0);
    expect(later!.x - 100).toBeLessThan(2);
    s.update(1);
    expect(s.apply([car('a', 100, 100)])[0]).toMatchObject({ x: 100, y: 100, angle: 0 });
  });

  it('adds up corrections that come before the last one has faded', () => {
    const s = new Smoothing();
    s.add(new Map([['a', { x: 5, y: 0, angle: 0 }]]));
    s.add(new Map([['a', { x: 5, y: 0, angle: 0 }]]));
    expect(s.apply([car('a', 0, 0)])[0]!.x).toBe(10);
  });

  it('shows a long jump as it is', () => {
    const s = new Smoothing();
    s.add(new Map([['a', { x: SNAP_DISTANCE + 1, y: 0, angle: 0 }]]));
    expect(s.apply([car('a', 0, 0)])[0]!.x).toBe(0);
  });
});

describe('shiftPoses', () => {
  it('moves the poses of the tick before by the corrections', () => {
    const previous = new Map([['a', { x: 10, y: 10, angle: 1 }], ['b', { x: 0, y: 0, angle: 0 }]]);
    const shifted = shiftPoses(previous, new Map([['a', { x: 3, y: -2, angle: 0.5 }]]));
    expect(shifted.get('a')).toEqual({ x: 7, y: 12, angle: 0.5 });
    expect(shifted.get('b')).toEqual({ x: 0, y: 0, angle: 0 });
  });
});
