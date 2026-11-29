import { stepCar } from './car';
import { boardTrain, dropPatch, endItems, isTrain, placeItemBoxes, stepTrain, reversedSteering, shockSteering, updateDrops, updateItemBoxes, updateItems } from './items';
import { collideCars, collideWithWalls } from './collisions';
import { CELL_SIZE, isOnRoad, startGrid, type Track } from './track';
import { STOCK_SPEC, type CarSpec } from './spec';
import { NO_INPUT, forwardSpeed, type CarState, type DriverInput, type GameState } from './types';

/** Fixed simulation rate. Must be identical on all peers. */
export const TICK_RATE = 60;
export const TICK_DT = 1 / TICK_RATE;

/** Race rules. Times in seconds. */
export const RACE = {
  laps: 3,
  /** Length of the 3-2-1 countdown. */
  countdown: 3,
  /** A car still on the throttle when the countdown ends is held this long after GO. */
  jumpStartPenalty: 1,
  /** Once the winner is home, the others get this long before the race is called. */
  finishTimeout: 30,
};

export interface RaceOptions {
  laps?: number;
  /** Seconds; 0 starts racing on the first tick (handy in tests). */
  countdown?: number;
  /** Seed for the sim's PRNG (item boxes); peers racing together must use the same one. */
  seed?: number;
  /** Ids of the computer-driven cars (they get the express train far more rarely, see `boxItem`). */
  aiCars?: readonly string[];
  /** How each car is built, by id; a car not listed is the stock all-rounder. */
  specs?: Readonly<Record<string, CarSpec>>;
}

/** How far along the track a car may move between ticks when updating progress. */
const PROGRESS_WINDOW = CELL_SIZE * 2;

export function createGame(track: Track, carIds: readonly string[], options: RaceOptions = {}): GameState {
  const laps = options.laps ?? RACE.laps;
  if (!(laps >= 1)) throw new Error(`A race needs at least one lap, got ${laps}`);
  const grid = startGrid(track, carIds.length);
  const cars = carIds.map((id, i): CarState => {
    const { x, y, angle } = grid[i]!;
    const { s } = track.centerline.project(x, y);
    const progress = track.centerline.delta(0, s); // behind the line → negative
    return {
      id, spec: { ...(options.specs?.[id] ?? STOCK_SPEC) }, ai: options.aiCars?.includes(id) ?? false, x, y, angle, vx: 0, vy: 0, spin: 0, skid: 0, steering: 0, braking: false,
      onRoad: isOnRoad(track, x, y), s, progress,
      penalty: 0, jumpStart: false, finishTick: null, lapTicks: [],
      item: null, charges: 0, useHeld: false, bumpTime: 0, boostTime: 0,
      sparkTime: 0, shockTime: 0, shockSteer: 0, shockHold: 0, reverseTime: 0, reversedTime: 0,
      slowTime: 0, slowedTime: 0, oilTime: 0, sandTime: 0, sandedTime: 0, trainTime: 0, trainS: 0, trainOffset: 0, trainKnockTime: 0,
    };
  });
  const startTick = Math.round((options.countdown ?? RACE.countdown) * TICK_RATE);
  return {
    tick: 0, phase: 'countdown', laps, startTick, endTick: null, cars, bumps: [], contacts: [],
    itemBoxes: placeItemBoxes(track), pickups: [], drops: [], dropEvents: [], rng: (options.seed ?? 1) >>> 0,
  };
}

/** Advance the whole game by exactly one tick. `inputs` is keyed by car id. */
export function stepGame(track: Track, state: GameState, inputs: ReadonlyMap<string, DriverInput>): void {
  if (state.phase === 'countdown' && state.tick >= state.startTick) startRace(state);

  state.dropEvents = [];
  for (const car of state.cars) {
    const input = inputs.get(car.id) ?? NO_INPUT;
    if (state.phase === 'countdown') {
      // Cars are held on the grid; revving is fine, but still revving at GO earns a penalty.
      // A car without an input for the tick gets the benefit of the doubt (off the throttle).
      car.jumpStart = input.throttle;
      stepCar(car, NO_INPUT, TICK_DT, car.onRoad, track.centerline.pointAt(car.s).angle);
    } else {
      // A finished car laps on (autopilot) among the cars still racing, but uses no more items
      const effective = car.penalty > 0 ? NO_INPUT : car.finishTick !== null ? { ...input, useItem: false } : input;
      const used = updateItems(car, effective, TICK_DT);
      if (used === 'oil' || used === 'sand') dropPatch(state, car, used);
      if (used === 'train') boardTrain(track, car);
      const steered = shockSteering(state, car, reversedSteering(car, effective, TICK_DT), TICK_DT);
      if (isTrain(car)) stepTrain(track, car, steered, TICK_DT);
      else stepCar(car, steered, TICK_DT, car.onRoad, track.centerline.pointAt(car.s).angle);
      car.penalty = Math.max(car.penalty - TICK_DT, 0);
    }
  }
  state.bumps = [];
  state.contacts = [];
  collideCars(state.cars, state.bumps, state.contacts);

  state.tick++;
  const raceDistance = state.laps * track.centerline.length;
  for (const car of state.cars) {
    // A train runs on rails that stay on the road (and would lose its speed to a bounce)
    if (!isTrain(car)) collideWithWalls(track, car, state.bumps);
    car.onRoad = isOnRoad(track, car.x, car.y);

    const { s } = track.centerline.project(car.x, car.y, car.s, PROGRESS_WINDOW);
    car.progress += track.centerline.delta(car.s, s);
    car.s = s;

    if (state.phase === 'racing') {
      // Driving back and forth over the line counts a lap only once
      while (car.lapTicks.length < state.laps && car.progress >= (car.lapTicks.length + 1) * track.centerline.length) {
        car.lapTicks.push(state.tick);
      }
    }
    if (state.phase === 'racing' && car.finishTick === null && car.progress >= raceDistance) {
      car.finishTick = state.tick;
      endItems(car);
    }
  }
  updateItemBoxes(state, TICK_DT);
  updateDrops(state, TICK_DT);
  if (state.phase === 'racing' && raceOver(state)) {
    state.phase = 'finished';
    state.endTick = state.tick;
  }
}

function startRace(state: GameState): void {
  state.phase = 'racing';
  for (const car of state.cars) {
    if (car.jumpStart) car.penalty = RACE.jumpStartPenalty;
    car.jumpStart = false; // only means something during the countdown
  }
}

function raceOver(state: GameState): boolean {
  let first = Infinity;
  let all = true;
  for (const car of state.cars) {
    if (car.finishTick === null) all = false;
    else first = Math.min(first, car.finishTick);
  }
  return all || state.tick >= first + RACE.finishTimeout * TICK_RATE;
}

/**
 * Race order: finished cars by finish tick, then everyone else by distance driven.
 * Equal cars keep their grid order, so the result is the same on every peer.
 */
export function standings(state: GameState): CarState[] {
  return [...state.cars].sort((a, b) => {
    if (a.finishTick !== null || b.finishTick !== null) {
      if (a.finishTick === null) return 1;
      if (b.finishTick === null) return -1;
      if (a.finishTick !== b.finishTick) return a.finishTick - b.finishTick;
    }
    return b.progress - a.progress;
  });
}

/** 1-based race position of a car. */
export function position(state: GameState, car: CarState): number {
  return standings(state).indexOf(car) + 1;
}

/** Seconds since GO: the finish time for finished cars, else the running race clock (0 before GO). */
export function raceTime(state: GameState, car?: CarState): number {
  const end = car?.finishTick ?? state.endTick ?? state.tick;
  return Math.max(end - state.startTick, 0) / TICK_RATE;
}

/** Seconds each completed lap took, in order (the first one timed from GO). */
export function lapTimes(state: GameState, car: CarState): number[] {
  return car.lapTicks.map((t, i) => (t - (i === 0 ? state.startTick : car.lapTicks[i - 1]!)) / TICK_RATE);
}

/** Whole seconds left of the countdown (3, 2, 1); 0 once the race is under way. */
export function countdownSeconds(state: GameState): number {
  return state.phase === 'countdown' ? Math.ceil(Math.max(state.startTick - state.tick, 0) / TICK_RATE) : 0;
}

/** 0 while on the grid, 1 after crossing the line the first time, etc. */
export function currentLap(track: Track, car: CarState): number {
  return car.progress < 0 ? 0 : Math.floor(car.progress / track.centerline.length) + 1;
}

/** True when the car is moving against the race direction. */
export function isWrongWay(track: Track, car: CarState): boolean {
  const { angle } = track.centerline.pointAt(car.s);
  const speed = forwardSpeed(car);
  const heading = speed >= 0 ? car.angle : car.angle + Math.PI;
  return Math.abs(speed) > 30 && Math.cos(heading - angle) < -0.3;
}
