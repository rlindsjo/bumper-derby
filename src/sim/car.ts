import { ITEMS } from './items';
import type { CarState, DriverInput } from './types';

/** Tuning. Units are px, seconds and radians. Arcade feel, not a simulation. */
export const CAR = {
  /**
   * Arcade steering: the car rotates at up to this rate (rad/s) at any speed above
   * fullTurnSpeed, so turn radius = speed / turnRate (≈ 170 px at top speed).
   */
  turnRate: 2.3,
  /** Below this speed the turn rate scales down, so a stopped car can't spin on the spot. */
  fullTurnSpeed: 120,
  /** How quickly the steering input reaches full lock (per second, 0..1). */
  steeringRate: 5,
  maxSpeed: 400,
  offRoadMaxSpeed: 180,
  reverseMaxSpeed: 130,
  acceleration: 220,
  brakeDeceleration: 600,
  coastDeceleration: 120,
  /** Drag when going faster than max speed (e.g. after being shoved). */
  overspeedDrag: 500,
  /**
   * Tyre grip: how fast sideways sliding is removed (px/s²). Lower = more drift.
   * Oil patches etc. can later lower this.
   */
  grip: 1400,
  /** How fast bump-induced spin dies out (rad/s²). */
  spinDamping: 9,
  /** Grip multiplier while skidding after a hard bump (see `skid` in CarState). */
  skidGrip: 0.12,
  /** Spin damping multiplier while skidding, so a knocked car keeps rotating (fishtail). */
  skidSpinDamping: 0.25,
  /** Steering authority while skidding (the tyres are loose). */
  skidSteer: 0.5,
  /** Engine can't push a skidding car beyond this speed. */
  skidMaxSpeed: 260,
  /** Top speed while boosting (sim/items.ts), on or off the road. */
  boostMaxSpeed: 560,
  /** Acceleration while boosting; the boost drives the car even without throttle. */
  boostAcceleration: 900,
};

/**
 * Multiplier on tyre grip for the car's current situation (1 = normal).
 * Single place for grip modifiers: bump skids now, oil patches later.
 */
export function gripFactor(car: CarState): number {
  return car.skid > 0 ? CAR.skidGrip : 1;
}

function approach(value: number, target: number, maxDelta: number): number {
  if (value < target) return Math.min(value + maxDelta, target);
  return Math.max(value - maxDelta, target);
}

/** Advance one car by dt seconds (driving only; collisions are handled separately). Mutates `car`. */
export function stepCar(car: CarState, input: DriverInput, dt: number, onRoad: boolean): void {
  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  // Split velocity into forward and sideways (right) components
  let forward = car.vx * fx + car.vy * fy;
  let side = -car.vx * fy + car.vy * fx;

  // Engine and brakes act along the heading
  const skidding = car.skid > 0;
  const boosting = car.boostTime > 0;
  const top = boosting ? CAR.boostMaxSpeed : onRoad ? CAR.maxSpeed : CAR.offRoadMaxSpeed;
  const slowed = car.slowedTime > 0 ? CAR.maxSpeed * ITEMS.slowedSpeed : Infinity;
  const max = Math.min(top, skidding ? CAR.skidMaxSpeed : Infinity, slowed);
  if (boosting && !input.brake) {
    if (forward < max) forward = Math.min(forward + CAR.boostAcceleration * dt, max);
  } else if (input.throttle && forward < max) {
    forward = Math.min(forward + CAR.acceleration * dt, max);
  } else if (input.brake) {
    // Brake to standstill, then reverse
    forward = forward > 0
      ? Math.max(forward - CAR.brakeDeceleration * dt, 0)
      : Math.max(forward - CAR.acceleration * 0.6 * dt, -CAR.reverseMaxSpeed);
  } else if (!input.throttle) {
    forward = approach(forward, 0, CAR.coastDeceleration * dt);
  }
  if (forward > max) forward = approach(forward, max, CAR.overspeedDrag * dt);

  // Grip removes sliding; whatever is left is drift
  side = approach(side, 0, CAR.grip * gripFactor(car) * dt);
  car.skid = Math.max(car.skid - dt, 0);

  // Steering eases towards the requested direction
  const target = Math.max(-1, Math.min(input.steer, 1));
  car.steering = approach(car.steering, target, CAR.steeringRate * dt);

  // Turn rate is capped; scaled down at low speed, reversed when reversing
  const speedFactor = Math.max(-1, Math.min(forward / CAR.fullTurnSpeed, 1));
  const steer = car.steering * (skidding ? CAR.skidSteer : 1);
  car.angle += (steer * CAR.turnRate * speedFactor + car.spin) * dt;
  car.spin = approach(car.spin, 0, CAR.spinDamping * (skidding ? CAR.skidSpinDamping : 1) * dt);

  // Back to world velocity using the old heading's axes, then move
  car.vx = forward * fx - side * fy;
  car.vy = forward * fy + side * fx;
  car.x += car.vx * dt;
  car.y += car.vy * dt;
}
