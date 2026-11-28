import { nextRandom } from './random';
import { BODY } from './collisions';
import { isOnRoad, type Track } from './track';
import type { CarState, ContactKind, DriverInput, GameState, ItemBox, ItemKind } from './types';

/** Item tuning. Times in seconds. */
export const ITEMS = {
  /** Charges an item comes with when picked up. */
  charges: { bump: 3, boost: 3, spark: 3, reverse: 3, slow: 3 } satisfies Record<ItemKind, number>,
  /** How long one charge of bump mode lasts at most; its first hit on a car ends it. */
  bumpDuration: 3,
  /** How long one charge of boost lasts (top speed and acceleration in `CAR.boost*`). */
  boostDuration: 1.5,
  /** How long one spark charge stays armed; the first car it touches (or that touches it) ends it. */
  sparkDuration: 3,
  /** Seconds of wild steering for a car shocked by a spark. */
  shockDuration: 2,
  /** While shocked, the steering jerks to a new random direction every [min, max) seconds... */
  shockJerkTime: [0.12, 0.3] as const,
  /** ...with a strength in [min, max) (added to the steering input, which is then clamped to ±1). */
  shockJerkSize: [0.7, 1.4] as const,
  /** How long one reverse charge stays armed; the first car it touches (or that touches it) ends it. */
  reverseDuration: 3,
  /** Seconds with left and right swapped for a car hit by a reverse charge. */
  reversedDuration: 3,
  /** How long one slow charge stays armed; the first car it touches (or that touches it) ends it. */
  slowDuration: 3,
  /** Seconds at a crawl for a car hit by a slow charge... */
  slowedDuration: 3,
  /** ...whose engine can't take it past this share of `CAR.maxSpeed` meanwhile (boost included). */
  slowedSpeed: 0.3,
  /** Item boxes: rows across the road at these fractions of a lap... */
  boxRows: [0.3, 0.7],
  /** ...one box at each of these sideways offsets from the centerline (px, dropped where off the road). */
  boxLanes: [-75, -25, 25, 75],
  /** Half the size of a box (px); a car picks it up when its body touches it. */
  boxRadius: 14,
  /** Seconds until a box that was driven through is back. */
  boxRespawn: 4,
  /** Items that arm the car and hit the first car it touches (or that touches it). */
  contactKinds: ['spark', 'reverse', 'slow'] as readonly ContactKind[],
  /** What a box can give, all equally likely. */
  boxItems: ['bump', 'boost', 'spark', 'reverse', 'slow'] as readonly ItemKind[],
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
    case 'spark':
      return car.sparkTime;
    case 'reverse':
      return car.reverseTime;
    case 'slow':
      return car.slowTime;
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
  car.sparkTime = Math.max(car.sparkTime - dt, 0);
  car.reverseTime = Math.max(car.reverseTime - dt, 0);
  car.slowTime = Math.max(car.slowTime - dt, 0);
  car.slowedTime = Math.max(car.slowedTime - dt, 0);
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
    case 'spark':
      car.sparkTime = ITEMS.sparkDuration;
      break;
    case 'reverse':
      car.reverseTime = ITEMS.reverseDuration;
      break;
    case 'slow':
      car.slowTime = ITEMS.slowDuration;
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

/** True while a fired spark charge is waiting for a car to touch. */
export function isSparkArmed(car: CarState): boolean {
  return car.sparkTime > 0;
}

/** Contact charges the car has armed right now. */
export function armedCharges(car: CarState): ContactKind[] {
  return ITEMS.contactKinds.filter((k) => effectTime(car, k) > 0);
}

/** A contact charge went off: it is used up. */
export function disarm(car: CarState, kind: ContactKind): void {
  switch (kind) {
    case 'spark':
      car.sparkTime = 0;
      break;
    case 'reverse':
      car.reverseTime = 0;
      break;
    case 'slow':
      car.slowTime = 0;
      break;
  }
}

/** A car touched by an armed contact charge gets its effect. */
export function hitWithCharge(car: CarState, kind: ContactKind): void {
  switch (kind) {
    case 'spark':
      shock(car);
      break;
    case 'reverse':
      car.reversedTime = ITEMS.reversedDuration; // a second hit restarts it, never stacks
      break;
    case 'slow':
      car.slowedTime = ITEMS.slowedDuration; // likewise
      break;
  }
}

/** True while a fired reverse charge is waiting for a car to touch. */
export function isReverseArmed(car: CarState): boolean {
  return car.reverseTime > 0;
}

/** True while a fired slow charge is waiting for a car to touch. */
export function isSlowArmed(car: CarState): boolean {
  return car.slowTime > 0;
}

/** True while the car crawls after a slow charge (top speed capped, see `CAR` and `stepCar`). */
export function isSlowed(car: CarState): boolean {
  return car.slowedTime > 0;
}

/** True while the car has left and right swapped after a reverse charge. */
export function isReversed(car: CarState): boolean {
  return car.reversedTime > 0;
}

/**
 * The input a car actually steers with: left and right swapped while it is reversed.
 * Every car gets this, AI included (the AI compensates in `aiRaceInput`, at a price).
 * Ticks the effect down; call once per tick, racing only. Mutates `car`.
 */
export function reversedSteering(car: CarState, input: DriverInput, dt: number): DriverInput {
  if (car.reversedTime <= 0) return input;
  car.reversedTime = Math.max(car.reversedTime - dt, 0);
  return { ...input, steer: -input.steer };
}

/** True while the car's steering goes wild after a spark. */
export function isShocked(car: CarState): boolean {
  return car.shockTime > 0;
}

/** Shock a car: wild steering for ITEMS.shockDuration (a second shock restarts it, never stacks). */
export function shock(car: CarState): void {
  car.shockTime = ITEMS.shockDuration;
}

/**
 * The input a car actually steers with: while shocked, random jerks (from the game's
 * seeded PRNG) are added to the steering, so the driver fights the wheel. Ticks the shock
 * down; call once per tick, racing only. Mutates `car` and `state.rng`.
 */
export function shockSteering(state: GameState, car: CarState, input: DriverInput, dt: number): DriverInput {
  if (car.shockTime <= 0) return input;
  car.shockHold -= dt;
  if (car.shockHold <= 0) {
    const [minT, maxT] = ITEMS.shockJerkTime;
    const [minS, maxS] = ITEMS.shockJerkSize;
    car.shockHold = minT + (maxT - minT) * nextRandom(state);
    const size = minS + (maxS - minS) * nextRandom(state);
    // Mostly flip sides, so it shakes rather than just pulling one way
    const prev = Math.sign(car.shockSteer) || (nextRandom(state) < 0.5 ? 1 : -1);
    const side = nextRandom(state) < 0.75 ? -prev : prev;
    car.shockSteer = side * size;
  }
  car.shockTime = Math.max(car.shockTime - dt, 0);
  const jerk = car.shockSteer;
  if (car.shockTime === 0) {
    car.shockSteer = 0;
    car.shockHold = 0;
  }
  return { ...input, steer: Math.max(-1, Math.min(input.steer + jerk, 1)) };
}
