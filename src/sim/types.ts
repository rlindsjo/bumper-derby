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
  /** Item button: uses a charge of the held item when it goes down (see sim/items.ts). Omitted = not pressed. */
  useItem?: boolean;
}

export const NO_INPUT: DriverInput = { throttle: false, brake: false, steer: 0, useItem: false };

/** Items a car can hold (one kind at a time). */
export type ItemKind = 'bump' | 'boost' | 'spark' | 'reverse' | 'slow';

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
  /** Item held, if any; a car holds one kind at a time. */
  item: ItemKind | null;
  /** Charges left of the held item (0 when none is held). */
  charges: number;
  /** Item button was down last tick, so holding it uses only one charge. */
  useHeld: boolean;
  /** Seconds of bump mode left (hits are much harder meanwhile); 0 = off. */
  bumpTime: number;
  /** Seconds of boost left (higher top speed, strong acceleration); 0 = off. */
  boostTime: number;
  /** Seconds a fired spark charge stays armed; the first car touched gets shocked. 0 = not armed. */
  sparkTime: number;
  /** Seconds of wild steering left after being shocked by a spark; 0 = fine. */
  shockTime: number;
  /** Current random steering jerk while shocked (-1..1, added to the steering input). */
  shockSteer: number;
  /** Seconds until the next steering jerk while shocked. */
  shockHold: number;
  /** Seconds a fired reverse charge stays armed; the first car touched gets its steering swapped. 0 = not armed. */
  reverseTime: number;
  /** Seconds left with left and right swapped after being hit by a reverse charge; 0 = normal. */
  reversedTime: number;
  /** Seconds a fired slow charge stays armed; the first car touched gets slowed down. 0 = not armed. */
  slowTime: number;
  /** Seconds left at a crawl (top speed `ITEMS.slowedSpeed`) after being hit by a slow charge; 0 = normal. */
  slowedTime: number;
  /** Tick at which the car completed the last lap; null while still racing (or DNF). */
  finishTick: number | null;
  /** Tick at which each lap was completed (the first time over the line for it), in order. */
  lapTicks: number[];
}

/** A hit during one tick, for effects (sparks, shake, sound). Not used by the sim itself. */
export interface BumpEvent {
  kind: 'car' | 'wall';
  /** Contact point in world px. */
  x: number;
  y: number;
  /** Unit normal at the contact: from the first car towards the second, or from the wall into the road. */
  nx: number;
  ny: number;
  /** Closing speed along the normal (px/s); the harder the hit, the bigger. */
  strength: number;
  /** Ids of the cars involved: two for a car hit, one for a kerb hit. */
  cars: string[];
  /** A car hit where at least one car was in bump mode. */
  powered: boolean;
}

/** Items that arm a car and hit the first car it touches (see `ITEMS.contactKinds`). */
export type ContactKind = Extract<ItemKind, 'spark' | 'reverse' | 'slow'>;

/** A car armed with a contact charge touched another car this tick: `to` gets `from`'s effect. */
export interface ContactEvent {
  kind: ContactKind;
  from: string;
  to: string;
  /** Contact point in world px. */
  x: number;
  y: number;
}

/** A box on the track that gives a random item to a car with an empty slot. */
export interface ItemBox {
  x: number;
  y: number;
  /** Seconds until it is back after being driven through; 0 = there. */
  respawn: number;
}

/** A car drove through an item box this tick, for effects and sound. */
export interface PickupEvent {
  car: string;
  x: number;
  y: number;
  /** Item it got; null when its slot was already full (the box still breaks). */
  item: ItemKind | null;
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
  /** Hits during the last tick (replaced every tick). */
  bumps: BumpEvent[];
  /** Contact charges going off during the last tick (replaced every tick). */
  contacts: ContactEvent[];
  itemBoxes: ItemBox[];
  /** Item box pickups during the last tick (replaced every tick). */
  pickups: PickupEvent[];
  /** Seeded PRNG state (sim/random.ts); the only source of randomness in the sim. */
  rng: number;
}

/** Speed along the car's heading (negative when reversing). */
export function forwardSpeed(car: CarState): number {
  return car.vx * Math.cos(car.angle) + car.vy * Math.sin(car.angle);
}
