import { ITEMS } from './items';
import type { CarState, DriverInput } from './types';

/** Tuning. Units are px, seconds and radians. Arcade feel, not a simulation. */
export const CAR = {
  /**
   * Arcade steering: the car rotates at up to this rate (rad/s) at any speed above
   * fullTurnSpeed, so turn radius = speed / turnRate (≈ 170 px at top speed).
   */
  turnRate: 2.3,
  /** Below this speed the turn rate scales down, so a coasting, stopped car can't spin on the spot. */
  fullTurnSpeed: 120,
  /**
   * Share of the turn rate a car always has while a pedal is pressed, even standing still
   * (wheels spinning, the car scrubs round): throttle turns it like driving forward, brake /
   * reverse like reversing. Gets a car wedged nose-first in a corner out again.
   */
  pedalTurn: 0.45,
  /**
   * Wrong-way assist, felt rather than seen: once the heading is more than `assistFrom` (rad)
   * off the race direction, steering back towards it turns up to `assistToward` faster and
   * steering further away up to `assistAway` slower, fully at `assistFull`. The car never
   * steers by itself.
   */
  assistFrom: (75 * Math.PI) / 180,
  assistFull: (150 * Math.PI) / 180,
  assistToward: 0.3,
  assistAway: 0.5,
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
  /**
   * Self-righting after a knock: while skidding, the car is sprung back towards the track
   * direction (spin acceleration = stiffness × heading error − damping × spin). A hit
   * still twists the car hard for a moment, then it swings back roughly forward.
   */
  recoverStiffness: 16,
  recoverDamping: 6,
  /** Top speed while boosting (sim/items.ts), on or off the road. */
  boostMaxSpeed: 560,
  /** Acceleration while boosting; the boost drives the car even without throttle. */
  boostAcceleration: 900,
};

/** Top speed on the road (px/s) for the car's build. */
export function topSpeed(car: CarState): number {
  return CAR.maxSpeed * car.spec.topSpeed;
}

/** Engine acceleration (px/s²): the same engine pulls a heavier car more slowly. */
export function acceleration(car: CarState): number {
  return (CAR.acceleration * car.spec.power) / car.spec.mass;
}

/** Brake deceleration (px/s²): a heavier car stops later, though not in proportion to its weight. */
export function brakeDeceleration(car: CarState): number {
  return CAR.brakeDeceleration / Math.sqrt(car.spec.mass);
}

/**
 * Tyre grip (px/s², see `CAR.grip`) before situational modifiers: the same tyres hold a heavier
 * car less. A bend needs speed × turn rate; with less grip than that the car drifts wide.
 */
export function baseGrip(car: CarState): number {
  return (CAR.grip * car.spec.grip) / car.spec.mass;
}

/** Turn rate (rad/s, see `CAR.turnRate`) for the car's build. */
export function turnRate(car: CarState): number {
  return CAR.turnRate * car.spec.steering;
}

/**
 * Multiplier on tyre grip for the car's current situation (1 = normal).
 * Single place for grip modifiers: bump skids, and oil patches (which make the car skid).
 */
export function gripFactor(car: CarState): number {
  return car.skid > 0 ? CAR.skidGrip : 1;
}

function approach(value: number, target: number, maxDelta: number): number {
  if (value < target) return Math.min(value + maxDelta, target);
  return Math.max(value - maxDelta, target);
}

/** Shortest signed turn from angle a to angle b, in (-π, π]. */
export function angleTo(a: number, b: number): number {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
}

/**
 * Multiplier on a turn rate `turn` (rad/s) for a car whose heading is `error` (rad) off the
 * race direction: above 1 when turning back towards it, below 1 when turning further away.
 */
export function wrongWayAssist(error: number, turn: number): number {
  const off = Math.abs(error);
  if (off <= CAR.assistFrom || turn === 0) return 1;
  const a = Math.min((off - CAR.assistFrom) / (CAR.assistFull - CAR.assistFrom), 1);
  return Math.sign(turn) === Math.sign(error) ? 1 + CAR.assistToward * a : 1 - CAR.assistAway * a;
}

/**
 * Advance one car by dt seconds (driving only; collisions are handled separately). Mutates `car`.
 * `trackAngle` is the race direction at the car; a knocked car swings back towards it.
 */
export function stepCar(car: CarState, input: DriverInput, dt: number, onRoad: boolean, trackAngle?: number): void {
  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  // Split velocity into forward and sideways (right) components
  let forward = car.vx * fx + car.vy * fy;
  let side = -car.vx * fy + car.vy * fx;

  // Engine and brakes act along the heading
  const skidding = car.skid > 0;
  const boosting = car.boostTime > 0;
  const top = boosting ? CAR.boostMaxSpeed : onRoad ? topSpeed(car) : CAR.offRoadMaxSpeed;
  const slowed = car.slowedTime > 0 ? topSpeed(car) * ITEMS.slowedSpeed : Infinity;
  const sanded = car.sandedTime > 0;
  car.braking = input.brake && forward > 0;
  const max = Math.min(top, skidding ? CAR.skidMaxSpeed : Infinity, slowed, sanded ? topSpeed(car) * ITEMS.sandedSpeed : Infinity);
  if (boosting && !input.brake) {
    if (forward < max) forward = Math.min(forward + CAR.boostAcceleration * dt, max);
  } else if (input.throttle && forward < max) {
    forward = Math.min(forward + acceleration(car) * dt, max);
  } else if (input.brake) {
    // Brake to standstill, then reverse
    forward = forward > 0
      ? Math.max(forward - brakeDeceleration(car) * dt, 0)
      : Math.max(forward - acceleration(car) * 0.6 * dt, -CAR.reverseMaxSpeed);
  } else if (!input.throttle) {
    forward = approach(forward, 0, CAR.coastDeceleration * dt);
  }
  if (forward > max) forward = approach(forward, max, (sanded ? ITEMS.sandedDrag : CAR.overspeedDrag) * dt);

  // Grip removes sliding; whatever is left is drift
  side = approach(side, 0, baseGrip(car) * gripFactor(car) * dt);
  car.skid = Math.max(car.skid - dt, 0);

  // Steering eases towards the requested direction
  const target = Math.max(-1, Math.min(input.steer, 1));
  car.steering = approach(car.steering, target, CAR.steeringRate * dt);

  // Turn rate is capped; scaled down at low speed, reversed when reversing
  let speedFactor = Math.max(-1, Math.min(forward / CAR.fullTurnSpeed, 1));
  if ((input.throttle || boosting) && !input.brake && forward >= 0) speedFactor = Math.max(speedFactor, CAR.pedalTurn);
  else if (input.brake && forward <= 0) speedFactor = Math.min(speedFactor, -CAR.pedalTurn);
  const steer = car.steering * (skidding ? CAR.skidSteer : 1);
  let turn = steer * turnRate(car) * speedFactor;
  if (trackAngle !== undefined) turn *= wrongWayAssist(angleTo(car.angle, trackAngle), turn);
  car.angle += (turn + car.spin) * dt;
  if (skidding && trackAngle !== undefined) {
    const error = angleTo(car.angle, trackAngle);
    car.spin += (CAR.recoverStiffness * error - CAR.recoverDamping * car.spin) * dt;
  } else {
    car.spin = approach(car.spin, 0, CAR.spinDamping * (skidding ? CAR.skidSpinDamping : 1) * dt);
  }

  // Back to world velocity using the old heading's axes, then move
  car.vx = forward * fx - side * fy;
  car.vy = forward * fy + side * fx;
  car.x += car.vx * dt;
  car.y += car.vy * dt;
}
