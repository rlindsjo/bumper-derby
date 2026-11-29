/**
 * Everything in sim/ is pure: no DOM, no canvas, no timers.
 * Given the same state and inputs it must produce the same result,
 * so that peers can later run the same simulation in lockstep.
 */

import type { CarSpec } from './spec';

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
export type ItemKind = 'bump' | 'boost' | 'spark' | 'reverse' | 'slow' | 'oil' | 'sand' | 'train';

/** Items that drop a patch on the track behind the car (see `ITEMS.dropKinds`). */
export type DropKind = Extract<ItemKind, 'oil' | 'sand'>;

export interface CarState {
  id: string;
  /** How the car is built (mass, engine, tyres...; see sim/spec.ts). Fixed for the race. */
  spec: CarSpec;
  /** Driven by the computer (fixed for the race); item boxes hand it the express train far more rarely. */
  ai: boolean;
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
  /** Brakes on while rolling forward this tick (not reversing); the renderer lays skid marks for hard braking. */
  braking: boolean;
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
  /**
   * On the throttle during the countdown; still on it when the race starts is penalised.
   * Always false once racing (see `penalty` for a car being held).
   */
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
  /** Seconds until the car can drop its next oil patch (a short gap between drops); 0 = ready. */
  oilTime: number;
  /** Seconds until the car can drop its next sand patch; 0 = ready. */
  sandTime: number;
  /** Seconds left bogged down after driving into sand (top speed `ITEMS.sandedSpeed`, hard drag); 0 = normal. */
  sandedTime: number;
  /**
   * Seconds left as an express train: on rails along the track, very fast, steering only shifts
   * it sideways; it ploughs other cars aside and ignores oil, sand and slow. 0 = a car again.
   */
  trainTime: number;
  /** The train's place on its rails: distance along the centerline and sideways from it (px, + = right). */
  trainS: number;
  trainOffset: number;
  /** Seconds until an express train can knock this car again (it is being shoved clear meanwhile); 0 = can be knocked. */
  trainKnockTime: number;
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
  /** A car hit where at least one car was in bump mode or an express train. */
  powered: boolean;
  /** A car hit by an express train. */
  train: boolean;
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

/** A box on the track that gives a random item to a car, replacing the one it held. */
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
  /** Item it got (in place of any it held). */
  item: ItemKind;
}

/**
 * A patch of oil or sand dropped on the track. It works once: the first car to drive into
 * it gets the effect and the patch is gone. Unhit, it dries up after `ITEMS.dropLife`.
 */
export interface Drop {
  kind: DropKind;
  x: number;
  y: number;
  /** Seconds until it is gone if nobody drives into it. */
  life: number;
  /** Id of the car that dropped it; that car can't hit it for the first `ITEMS.dropGrace` seconds. */
  owner: string;
  /** From the sim's PRNG, in [0, 1): picks the patch's shape and turn, so every peer draws it the same. */
  seed: number;
}

/** A car dropped a patch (`hit` false) or drove into one (`hit` true) this tick, for effects and sound. */
export interface DropEvent {
  kind: DropKind;
  car: string;
  x: number;
  y: number;
  hit: boolean;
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
  /** Oil and sand patches lying on the track, oldest first. */
  drops: Drop[];
  /** Patches dropped and hit during the last tick (replaced every tick). */
  dropEvents: DropEvent[];
  /** Seeded PRNG state (sim/random.ts); the only source of randomness in the sim. */
  rng: number;
}

/** Speed along the car's heading (negative when reversing). */
export function forwardSpeed(car: CarState): number {
  return car.vx * Math.cos(car.angle) + car.vy * Math.sin(car.angle);
}
