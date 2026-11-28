import type { CarState, DriverInput } from './types';

/** Tuning. Units are px, seconds and radians. */
export const CAR = {
  /**
   * Arcade steering: the car rotates at up to this rate (rad/s) at any speed above
   * fullTurnSpeed, so turn radius = speed / turnRate (≈ 180 px at top speed).
   * A realistic bicycle model instead spins faster the faster you go.
   */
  turnRate: 3.0,
  /** Below this speed the turn rate scales down, so a stopped car can't spin on the spot. */
  fullTurnSpeed: 150,
  /** How quickly the steering input reaches full lock (per second, 0..1). */
  steeringRate: 6,
  maxSpeed: 550,
  offRoadMaxSpeed: 220,
  offRoadDrag: 500, // deceleration when above off-road max speed
  reverseMaxSpeed: 100,
  acceleration: 300,
  brakeDeceleration: 600,
  coastDeceleration: 120,
};

function approach(value: number, target: number, maxDelta: number): number {
  if (value < target) return Math.min(value + maxDelta, target);
  return Math.max(value - maxDelta, target);
}

/** Advance one car by dt seconds. Mutates `car`. */
export function stepCar(car: CarState, input: DriverInput, dt: number, onRoad: boolean): void {
  // Speed
  if (input.throttle) {
    car.speed += CAR.acceleration * dt;
  } else if (input.brake) {
    // Brake to standstill, then reverse slowly
    car.speed -= (car.speed > 0 ? CAR.brakeDeceleration : CAR.acceleration * 0.5) * dt;
  } else {
    car.speed = approach(car.speed, 0, CAR.coastDeceleration * dt);
  }
  const max = onRoad ? CAR.maxSpeed : CAR.offRoadMaxSpeed;
  if (car.speed > max) car.speed = approach(car.speed, max, (onRoad ? CAR.brakeDeceleration : CAR.offRoadDrag) * dt);
  car.speed = Math.max(-CAR.reverseMaxSpeed, car.speed);

  // Steering eases towards the requested direction
  car.steering = approach(car.steering, input.steer, CAR.steeringRate * dt);

  // Turn rate is capped; scaled down at low speed, reversed when reversing
  const speedFactor = Math.max(-1, Math.min(car.speed / CAR.fullTurnSpeed, 1));
  car.angle += car.steering * CAR.turnRate * speedFactor * dt;
  car.x += Math.cos(car.angle) * car.speed * dt;
  car.y += Math.sin(car.angle) * car.speed * dt;
}
