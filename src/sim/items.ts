import type { CarState, DriverInput, ItemKind } from './types';

/** Item tuning. Times in seconds. */
export const ITEMS = {
  /** Charges an item comes with when picked up (or given at the start). */
  charges: { bump: 3, boost: 3 } satisfies Record<ItemKind, number>,
  /** Item every car starts the race with (item boxes will hand out more later). */
  startItem: 'bump' as ItemKind | null,
  /** How long one charge of bump mode lasts. */
  bumpDuration: 3,
  /** How long one charge of boost lasts (top speed and acceleration in `CAR.boost*`). */
  boostDuration: 1.5,
};

/**
 * Give a car an item with its full charges. Items don't stack: a car already holding
 * one keeps it and the new one is lost. Returns whether the car took it.
 */
export function giveItem(car: CarState, kind: ItemKind): boolean {
  if (car.item !== null) return false;
  car.item = kind;
  car.charges = ITEMS.charges[kind];
  return true;
}

/** Seconds left of the effect a held/used item of this kind runs; 0 = not running. */
export function effectTime(car: CarState, kind: ItemKind): number {
  switch (kind) {
    case 'bump':
      return car.bumpTime;
    case 'boost':
      return car.boostTime;
  }
}

/**
 * Tick down item effects, and use a charge of the held item when the item button goes
 * down (not while it is held, so one press costs one charge). A press while that item's
 * effect is still running does nothing: effects don't stack either. The item is gone
 * when its last charge is used. Mutates `car`; call once per tick with its effective input.
 */
export function updateItems(car: CarState, input: DriverInput, dt: number): void {
  car.bumpTime = Math.max(car.bumpTime - dt, 0);
  car.boostTime = Math.max(car.boostTime - dt, 0);
  const pressed = input.useItem === true;
  if (pressed && !car.useHeld && car.item !== null && effectTime(car, car.item) === 0) {
    activate(car, car.item);
    if (--car.charges === 0) car.item = null;
  }
  car.useHeld = pressed;
}

function activate(car: CarState, kind: ItemKind): void {
  switch (kind) {
    case 'bump':
      car.bumpTime = ITEMS.bumpDuration;
      break;
    case 'boost':
      car.boostTime = ITEMS.boostDuration;
      break;
  }
}

/** True while the car's hits are extra hard. */
export function inBumpMode(car: CarState): boolean {
  return car.bumpTime > 0;
}

/** True while the car is boosting. */
export function isBoosting(car: CarState): boolean {
  return car.boostTime > 0;
}
