import type { CarState } from '../sim/types';

/** Follows a car, looking ahead in the direction it is moving. */
export class Camera {
  x = 0;
  y = 0;

  snapTo(car: CarState): void {
    this.x = car.x;
    this.y = car.y;
  }

  follow(car: CarState, dt: number): void {
    // Look ahead along the actual motion (works when sliding or bumped backwards too)
    const lookAhead = 0.35;
    const tx = car.x + Math.max(-180, Math.min(car.vx * lookAhead, 180));
    const ty = car.y + Math.max(-180, Math.min(car.vy * lookAhead, 180));
    const k = 1 - Math.exp(-dt * 4); // frame-rate independent smoothing
    this.x += (tx - this.x) * k;
    this.y += (ty - this.y) * k;
  }
}
