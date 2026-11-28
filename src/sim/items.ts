import type { CarState, DriverInput } from './types';

/** Item tuning. Times in seconds. */
export const ITEMS = {
  /** Bump mode charges every car starts the race with (item boxes will hand out more later). */
  bumpCharges: 3,
  /** How long one charge of bump mode lasts. */
  bumpDuration: 3,
};

/**
 * Fire bump mode when the bump button goes down (not while it is held, so one press
 * costs one charge). Does nothing while bump mode is already running or without charges.
 * Mutates `car`; call once per tick with the car's effective input.
 */
export function updateBumpMode(car: CarState, input: DriverInput, dt: number): void {
  const pressed = input.bump === true;
  car.bumpTime = Math.max(car.bumpTime - dt, 0);
  if (pressed && !car.bumpHeld && car.bumpTime === 0 && car.bumpCharges > 0) {
    car.bumpCharges--;
    car.bumpTime = ITEMS.bumpDuration;
  }
  car.bumpHeld = pressed;
}

/** True while the car's hits are extra hard. */
export function inBumpMode(car: CarState): boolean {
  return car.bumpTime > 0;
}
