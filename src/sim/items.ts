import { nextRandom } from './random';
import { BODY, carCircles } from './collisions';
import { isOnRoad, type Track } from './track';
import { CAR } from './car';
import type { CarState, ContactKind, DriverInput, DropKind, GameState, ItemBox, ItemKind } from './types';

/** Item tuning. Times in seconds. */
export const ITEMS = {
  /** Charges an item comes with when picked up. */
  charges: { bump: 3, boost: 3, spark: 3, reverse: 3, slow: 3, oil: 3, sand: 3 } satisfies Record<ItemKind, number>,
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
  /** Oil and sand: a press drops one patch this far (px) behind the car's centre... */
  dropBehind: 46,
  /** ...and the next one can't be dropped until this many seconds later. */
  dropGap: 0.5,
  /** Radius of a patch (px); a car drives into it when one of its body circles' centres is within `dropRadius + BODY.radius / 2`. */
  dropRadius: 22,
  /**
   * Seconds an unhit patch stays on the track: about a lap, so a patch can still be there
   * next time round, for its owner too. Each patch works only once.
   */
  dropLife: 30,
  /** The car that dropped a patch can't hit it for this long (it is still driving off it). */
  dropGrace: 1.5,
  /** At most this many patches lie on the track; a new one makes the oldest dry up. */
  maxDrops: 12,
  /** Oil: the car skids this long (low grip, see `CAR.skid*`)... */
  oilSkid: 1.2,
  /** ...and is spun this hard (rad/s) at top speed, less when slower, to a random side. */
  oilSpin: 5,
  /** Spin of a car crawling into oil, as a share of `oilSpin`. */
  oilMinSpin: 0.3,
  /** Sand: seconds bogged down... */
  sandedDuration: 1.2,
  /** ...with the engine unable to push the car past this share of `CAR.maxSpeed` (boost included)... */
  sandedSpeed: 0.45,
  /** ...and the car dragged down to it this hard (px/s², much harder than the usual overspeed drag). */
  sandedDrag: 1100,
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
  /** Items that drop a patch on the track. */
  dropKinds: ['oil', 'sand'] as readonly DropKind[],
  /** What a box can give, all equally likely. */
  boxItems: ['bump', 'boost', 'spark', 'reverse', 'slow', 'oil', 'sand'] as readonly ItemKind[],
};

/** A car whose centre comes closer than this (px) to a box's centre drives through it. */
export const BOX_REACH = ITEMS.boxRadius + BODY.radius + BODY.offset / 2;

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
 * The car gets a random item (from the game's seeded PRNG) that replaces whatever it held,
 * so a car with a good item has to choose whether to take a box. Call once per tick after
 * the cars moved.
 */
export function updateItemBoxes(state: GameState, dt: number): void {
  state.pickups = [];
  const reach = BOX_REACH;
  for (const box of state.itemBoxes) {
    if (box.respawn > 0) {
      box.respawn = Math.max(box.respawn - dt, 0);
      continue;
    }
    if (state.phase !== 'racing') continue;
    const car = state.cars.find((c) => Math.hypot(c.x - box.x, c.y - box.y) < reach);
    if (!car) continue;
    box.respawn = ITEMS.boxRespawn;
    const item = ITEMS.boxItems[Math.floor(nextRandom(state) * ITEMS.boxItems.length)]!;
    giveItem(car, item);
    state.pickups.push({ car: car.id, x: box.x, y: box.y, item });
  }
}

/**
 * Give a car an item with its full charges. Items don't stack: the new one replaces
 * whatever the car held (its unused charges are lost). Effects already running go on.
 */
export function giveItem(car: CarState, kind: ItemKind): void {
  car.item = kind;
  car.charges = ITEMS.charges[kind];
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
    case 'oil':
      return car.oilTime;
    case 'sand':
      return car.sandTime;
  }
}

/**
 * Tick down item effects, and use a charge of the held item when the item button goes
 * down (not while it is held, so one press costs one charge). A press while that item's
 * effect is still running does nothing: effects don't stack either. The item is gone
 * when its last charge is used. Mutates `car`; call once per tick with its effective input.
 * Returns the item kind a charge was used of this tick, or null (oil and sand are then
 * dropped by the caller, see `dropPatch`).
 */
export function updateItems(car: CarState, input: DriverInput, dt: number): ItemKind | null {
  car.bumpTime = Math.max(car.bumpTime - dt, 0);
  car.boostTime = Math.max(car.boostTime - dt, 0);
  car.sparkTime = Math.max(car.sparkTime - dt, 0);
  car.reverseTime = Math.max(car.reverseTime - dt, 0);
  car.slowTime = Math.max(car.slowTime - dt, 0);
  car.slowedTime = Math.max(car.slowedTime - dt, 0);
  car.oilTime = Math.max(car.oilTime - dt, 0);
  car.sandTime = Math.max(car.sandTime - dt, 0);
  car.sandedTime = Math.max(car.sandedTime - dt, 0);
  const pressed = input.useItem === true;
  let used: ItemKind | null = null;
  if (pressed && !car.useHeld && car.item !== null && effectTime(car, car.item) === 0) {
    used = car.item;
    activate(car, car.item);
    if (--car.charges === 0) car.item = null;
  }
  car.useHeld = pressed;
  return used;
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
    case 'oil':
      car.oilTime = ITEMS.dropGap;
      break;
    case 'sand':
      car.sandTime = ITEMS.dropGap;
      break;
  }
}

/**
 * Drop a patch of oil or sand on the track behind the car. With `ITEMS.maxDrops` already
 * lying about, the oldest one goes. Mutates `state` (drops, events and the PRNG).
 */
export function dropPatch(state: GameState, car: CarState, kind: DropKind): void {
  const x = car.x - Math.cos(car.angle) * ITEMS.dropBehind;
  const y = car.y - Math.sin(car.angle) * ITEMS.dropBehind;
  if (state.drops.length >= ITEMS.maxDrops) state.drops.splice(0, state.drops.length - ITEMS.maxDrops + 1);
  state.drops.push({ kind, x, y, life: ITEMS.dropLife, owner: car.id, seed: nextRandom(state) });
  state.dropEvents.push({ kind, car: car.id, x, y, hit: false });
}

/**
 * Age the patches on the track and let cars drive into them. Each patch works once: the
 * first car touching it (in car order, so every peer agrees) gets the effect and the patch
 * is gone. Unhit patches dry up after `ITEMS.dropLife`. Call once per tick after the cars moved.
 */
export function updateDrops(state: GameState, dt: number): void {
  const reach = ITEMS.dropRadius + BODY.radius / 2;
  const grace = ITEMS.dropLife - ITEMS.dropGrace;
  state.drops = state.drops.filter((drop) => {
    drop.life -= dt;
    if (drop.life <= 0) return false;
    if (state.phase !== 'racing') return true;
    const car = state.cars.find(
      (c) => (c.id !== drop.owner || drop.life < grace) && carCircles(c).some((p) => Math.hypot(p.x - drop.x, p.y - drop.y) < reach),
    );
    if (!car) return true;
    if (drop.kind === 'oil') oilCar(state, car);
    else sandCar(car);
    state.dropEvents.push({ kind: drop.kind, car: car.id, x: drop.x, y: drop.y, hit: true });
    return false;
  });
}

/** A car drove into oil: it skids and is spun to a random side, harder the faster it goes. */
export function oilCar(state: GameState, car: CarState): void {
  car.skid = Math.max(car.skid, ITEMS.oilSkid);
  const speed = Math.min(Math.hypot(car.vx, car.vy) / CAR.maxSpeed, 1);
  const side = nextRandom(state) < 0.5 ? -1 : 1;
  car.spin += side * ITEMS.oilSpin * Math.max(speed, ITEMS.oilMinSpin);
}

/** A car drove into sand: bogged down for `ITEMS.sandedDuration` (a second patch restarts it, never stacks). */
export function sandCar(car: CarState): void {
  car.sandedTime = ITEMS.sandedDuration;
}

/** True while the car is bogged down in sand. */
export function isSanded(car: CarState): boolean {
  return car.sandedTime > 0;
}

/** True when a press of the item button would drop a patch right now. */
export function canDrop(car: CarState): boolean {
  return (car.item === 'oil' || car.item === 'sand') && effectTime(car, car.item) === 0;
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
