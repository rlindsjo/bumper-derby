/**
 * Everything in sim/ is pure: no DOM, no canvas, no timers.
 * Given the same state and inputs it must produce the same result,
 * so that peers can later run the same simulation in lockstep.
 */

/** What a driver (human, AI or remote peer) wants the car to do this tick. */
export interface DriverInput {
  throttle: boolean;
  brake: boolean;
  /** -1 = full left, 0 = straight, 1 = full right */
  steer: -1 | 0 | 1;
}

export const NO_INPUT: DriverInput = { throttle: false, brake: false, steer: 0 };

export interface CarState {
  id: string;
  x: number;
  y: number;
  /** Heading in radians, 0 = pointing right (+x), increasing clockwise (canvas y is down). */
  angle: number;
  /** Forward speed in px/s */
  speed: number;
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
}

export interface GameState {
  tick: number;
  cars: CarState[];
}
