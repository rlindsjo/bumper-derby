import { nextRandom } from './random';
import { BODY } from './collisions';
import { isOnRoad, type Track } from './track';
import type { CarState, DriverInput, GameState, ItemBox, ItemKind } from './types';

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
  /** Item boxes: rows across the road at these fractions of a lap... */
  boxRows: [0.3, 0.7],
  /** ...one box at each of these sideways offsets from the centerline (px, dropped where off the road). */
  boxLanes: [-75, -25, 25, 75],
  /** Half the size of a box (px); a car picks it up when its body touches it. */
  boxRadius: 14,
  /** Seconds until a box that was driven through is back. */
  boxRespawn: 4,
  /** What a box can give, all equally likely. */
  boxItems: ['bump', 'boost'] as readonly ItemKind[],
};

/** Item boxes for a track: rows across the road at ITEMS.boxRows, kept fully on the road. */
export function placeItemBoxes(track: Track): ItemBox[] {
  const boxes: ItemBox[] = [];
  const r = ITEMS.boxRadius;
  for (const f of ITEMS.boxRows) {
    const p = track.centerline.pointAt(f * track.centerline.length);
    const nx = -Math.sin(p.angle);
    const ny = Math.cos(p.angle);
    for (const lane of ITEMS.boxLanes) {
      const x = p.x + nx * lane;
      const y = p.y + ny * lane;
      const corners = [[-r, -r], [r, -r], [r, r], [-r, r]] as const;
      if (corners.every(([dx, dy]) => isOnRoad(track, x + dx, y + dy))) boxes.push({ x, y, respawn: 0 });
    }
  }
  return boxes;
}

/**
 * Bring broken boxes back over time and let cars drive through the ones that are there.
 * A car with an empty slot gets a random item (from the game's seeded PRNG); a full slot
 * keeps its item, but the box breaks anyway. Call once per tick after the cars moved.
 */
export function updateItemBoxes(state: GameState, dt: number): void {
  state.pickups = [];
  const reach = ITEMS.boxRadius + BODY.radius + BODY.offset / 2;
  for (const box of state.itemBoxes) {
    if (box.respawn > 0) {
      box.respawn = Math.max(box.respawn - dt, 0);
      continue;
    }
    if (state.phase !== 'racing') continue;
    const car = state.cars.find((c) => Math.hypot(c.x - box.x, c.y - box.y) < reach);
    if (!car) continue;
    box.respawn = ITEMS.boxRespawn;
    let item: ItemKind | null = null;
    if (car.item === null) {
      item = ITEMS.boxItems[Math.floor(nextRandom(state) * ITEMS.boxItems.length)]!;
      giveItem(car, item);
    }
    state.pickups.push({ car: car.id, x: box.x, y: box.y, item });
  }
}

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
