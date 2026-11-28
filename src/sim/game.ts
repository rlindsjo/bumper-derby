import { stepCar } from './car';
import { collideCars, collideWithWalls } from './collisions';
import { CELL_SIZE, isOnRoad, startGrid, type Track } from './track';
import { NO_INPUT, forwardSpeed, type CarState, type DriverInput, type GameState } from './types';

/** Fixed simulation rate. Must be identical on all peers. */
export const TICK_RATE = 60;
export const TICK_DT = 1 / TICK_RATE;

/** How far along the track a car may move between ticks when updating progress. */
const PROGRESS_WINDOW = CELL_SIZE * 2;

export function createGame(track: Track, carIds: readonly string[]): GameState {
  const grid = startGrid(track, carIds.length);
  const cars = carIds.map((id, i): CarState => {
    const { x, y, angle } = grid[i]!;
    const { s } = track.centerline.project(x, y);
    const progress = track.centerline.delta(0, s); // behind the line → negative
    return { id, x, y, angle, vx: 0, vy: 0, spin: 0, skid: 0, steering: 0, onRoad: isOnRoad(track, x, y), s, progress };
  });
  return { tick: 0, cars };
}

/** Advance the whole game by exactly one tick. `inputs` is keyed by car id. */
export function stepGame(track: Track, state: GameState, inputs: ReadonlyMap<string, DriverInput>): void {
  for (const car of state.cars) {
    stepCar(car, inputs.get(car.id) ?? NO_INPUT, TICK_DT, car.onRoad);
  }
  collideCars(state.cars);
  for (const car of state.cars) {
    collideWithWalls(track, car);
    car.onRoad = isOnRoad(track, car.x, car.y);

    const { s } = track.centerline.project(car.x, car.y, car.s, PROGRESS_WINDOW);
    car.progress += track.centerline.delta(car.s, s);
    car.s = s;
  }
  state.tick++;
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
