import type { CarState } from '../sim/types';

/** Where a car was drawn from: its pose at the end of a tick. */
export interface Pose {
  x: number;
  y: number;
  angle: number;
}

/** A move longer than this within one tick is a jump (e.g. a new grid), not motion to smooth. */
const MAX_STEP = 100;

export function poses(cars: readonly CarState[]): Map<string, Pose> {
  return new Map(cars.map((c) => [c.id, { x: c.x, y: c.y, angle: c.angle }]));
}

/** Angle between a and b at fraction t, the short way round. */
export function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

/**
 * Cars to draw between two ticks: copies of `cars` (the latest tick) moved back towards their
 * pose of the tick before, `alpha` = how far into the next tick the frame is (0..1). The sim
 * runs at 60 Hz, so a 120 Hz screen would otherwise show every pose twice. Cars without a
 * previous pose, or that jumped, are drawn where they are.
 */
export function interpolateCars(
  previous: ReadonlyMap<string, Pose>,
  cars: readonly CarState[],
  alpha: number,
): CarState[] {
  const t = Math.min(Math.max(alpha, 0), 1);
  return cars.map((car) => {
    const p = previous.get(car.id);
    if (!p || Math.hypot(car.x - p.x, car.y - p.y) > MAX_STEP) return { ...car };
    return {
      ...car,
      x: p.x + (car.x - p.x) * t,
      y: p.y + (car.y - p.y) * t,
      angle: lerpAngle(p.angle, car.angle, t),
    };
  });
}
