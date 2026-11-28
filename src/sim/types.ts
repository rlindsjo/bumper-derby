/**
 * Everything in sim/ is pure: no DOM, no canvas, no timers.
 * Given the same state and inputs it must produce the same result,
 * so that peers can later run the same simulation in lockstep.
 */

/** What a driver (human, AI or remote peer) wants the car to do this tick. */
export interface DriverInput {
  throttle: boolean;
  brake: boolean;
  /** -1 = full left, 0 = straight, 1 = full right (analog values allowed, e.g. tilt or AI) */
  steer: number;
}

export const NO_INPUT: DriverInput = { throttle: false, brake: false, steer: 0 };

export interface CarState {
  id: string;
  x: number;
  y: number;
  /** Heading in radians, 0 = pointing right (+x), increasing clockwise (canvas y is down). */
  angle: number;
  /** Velocity in px/s. Can point away from the heading when sliding or after a bump. */
  vx: number;
  vy: number;
  /** Extra rotation in rad/s from bumps; decays over time. */
  spin: number;
  /** Seconds of reduced grip left after a hard bump; 0 = full grip. */
  skid: number;
  /** Current steering, -1 (full left) .. 1 (full right); eases towards the input */
  steering: number;
  onRoad: boolean;
  /** Position along the track centerline, [0, length) */
  s: number;
  /**
   * Total distance driven along the track since the start line; negative on the grid.
   * Driving the wrong way makes it go down, so laps can't be faked.
   */
  progress: number;
  /** Seconds the car is still held after a jump start; inputs are ignored meanwhile. */
  penalty: number;
  /** Pressed the throttle during the countdown (penalised when the race starts). */
  jumpStart: boolean;
  /** Tick at which the car completed the last lap; null while still racing (or DNF). */
  finishTick: number | null;
}

/** countdown → racing → finished (everyone is home, or the time limit after the winner ran out). */
export type RacePhase = 'countdown' | 'racing' | 'finished';

export interface GameState {
  tick: number;
  phase: RacePhase;
  /** Race length in laps. */
  laps: number;
  /** Tick at which the countdown ends and the race begins. */
  startTick: number;
  /** Tick at which the race was over (phase became 'finished'); null before. */
  endTick: number | null;
  cars: CarState[];
}

/** Speed along the car's heading (negative when reversing). */
export function forwardSpeed(car: CarState): number {
  return car.vx * Math.cos(car.angle) + car.vy * Math.sin(car.angle);
}
