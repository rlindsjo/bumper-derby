import type { Correction } from '../net/session';
import type { CarState } from '../sim/types';
import { lerpAngle, type Pose } from './interpolate';

/**
 * Hides the jumps a guest's cars make when a snapshot corrects its prediction: each car is
 * drawn offset by how far it jumped, the offset fading out over about 0.1 s.
 */

/** Time constant of the fade (s): after 0.1 s about 14 % of the jump is left. */
export const SMOOTH_TAU = 0.05;
/** A jump longer than this (px) is shown as it is: smoothing it would look worse. */
export const SNAP_DISTANCE = 150;
/** Offsets smaller than this (px and rad) are dropped. */
const DONE = 0.05;

export class Smoothing {
  private readonly offsets = new Map<string, Correction>();

  /** Adds a snapshot's corrections (old pose minus new, per car). */
  add(corrections: ReadonlyMap<string, Correction>): void {
    for (const [id, c] of corrections) {
      const o = this.offsets.get(id) ?? { x: 0, y: 0, angle: 0 };
      const next = { x: o.x + c.x, y: o.y + c.y, angle: lerpAngle(0, o.angle + c.angle, 1) };
      if (Math.hypot(next.x, next.y) > SNAP_DISTANCE) this.offsets.delete(id);
      else this.offsets.set(id, next);
    }
  }

  /** Fades the offsets by `dt` seconds. */
  update(dt: number): void {
    const keep = Math.exp(-dt / SMOOTH_TAU);
    for (const [id, o] of this.offsets) {
      const next = { x: o.x * keep, y: o.y * keep, angle: o.angle * keep };
      if (Math.abs(next.x) < DONE && Math.abs(next.y) < DONE && Math.abs(next.angle) < DONE / 100) this.offsets.delete(id);
      else this.offsets.set(id, next);
    }
  }

  /** The cars as drawn: copies with the offsets added. */
  apply(cars: readonly CarState[]): CarState[] {
    return cars.map((car) => {
      const o = this.offsets.get(car.id);
      return o ? { ...car, x: car.x + o.x, y: car.y + o.y, angle: car.angle + o.angle } : car;
    });
  }

  clear(): void {
    this.offsets.clear();
  }
}

/**
 * The poses of the tick before, moved by the same corrections as the cars, so drawing in
 * between ticks (render/interpolate.ts) goes on from where the cars are now.
 */
export function shiftPoses(previous: ReadonlyMap<string, Pose>, corrections: ReadonlyMap<string, Correction>): Map<string, Pose> {
  const shifted = new Map(previous);
  for (const [id, c] of corrections) {
    const p = previous.get(id);
    if (p) shifted.set(id, { x: p.x - c.x, y: p.y - c.y, angle: p.angle - c.angle });
  }
  return shifted;
}
