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
    const lookAhead = Math.max(-80, Math.min(car.speed * 0.4, 180));
    const tx = car.x + Math.cos(car.angle) * lookAhead;
    const ty = car.y + Math.sin(car.angle) * lookAhead;
    const k = 1 - Math.exp(-dt * 4); // frame-rate independent smoothing
    this.x += (tx - this.x) * k;
    this.y += (ty - this.y) * k;
  }
}
