import { nextRandom } from './random';
import { BODY, BUMP, carCircles } from './collisions';
import { CELL_SIZE, isOnRoad, type Track } from './track';
import { CAR, topSpeed } from './car';
import type { CarState, ContactKind, DriverInput, DropKind, GameState, ItemBox, ItemKind } from './types';

/** Item tuning. Times in seconds. */
export const ITEMS = {
  /** Charges an item comes with when picked up. */
  charges: { bump: 3, boost: 3, spark: 3, reverse: 3, slow: 3, oil: 3, sand: 3, train: 1 } satisfies Record<ItemKind, number>,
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
  /** ...whose engine can't take it past this share of its top speed (`topSpeed`) meanwhile (boost included). */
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
  /** ...with the engine unable to push the car past this share of its top speed (`topSpeed`, boost included)... */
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
  /** What a box can give, all equally likely (the express train comes on top of these, see `boxItem`). */
  boxItems: ['bump', 'boost', 'spark', 'reverse', 'slow', 'oil', 'sand'] as readonly ItemKind[],
  /**
   * Express train odds: weighed against the `boxItems` (1 each), the last car gets it with
   * this weight, the leader never, the cars in between in proportion to how far back they
   * are (with 7 box items: last 30 %, the middle of the field ~18 %, second of eight ~6 %).
   */
  trainOdds: 3,
  /** The AI's express train odds are scaled by this (0 = never). */
  trainAiOdds: 0.1,
  /** Seconds one express train lasts... */
  trainDuration: 4,
  /** ...at this speed (px/s, along its path), reached at `trainAccel` (px/s²)... */
  trainSpeed: 680,
  trainAccel: 1400,
  /** ...easing down to the car's top speed (`topSpeed`) over its last seconds, so the car takes the next bend. */
  trainExit: 0.4,
  /** It runs at most this far (px) sideways of the centerline, everywhere on the road... */
  trainLane: CELL_SIZE / 2 - 48,
  /** ...and steering moves it sideways at this speed (px/s) within that. */
  trainNudge: 170,
  /** A car further out than `trainLane` when it fires (or shoved out) is pulled in at this speed (px/s). */
  trainPull: 260,
  /** How fast (rad/s) the car turns to face where it is going (a car facing elsewhere when it fires). */
  trainTurn: 14,
  /** A car hit by a train skids this long, with bump mode's spin kick (`BUMP.poweredSpinKick`)... */
  trainSkid: 0.9,
  /** ...and is flung sideways off the train's path at least this fast (px/s). */
  trainShove: 360,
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
 * so a car with a good item has to choose whether to take a box. A car takes at most one
 * box per tick (it can touch two neighbours of a row at once), and none once it has finished
 * (its autopilot laps on among the cars still racing). Call once per tick after
 * the cars moved.
 */
export function updateItemBoxes(state: GameState, dt: number): void {
  state.pickups = [];
  const reach = BOX_REACH;
  const served = new Set<CarState>();
  for (const box of state.itemBoxes) {
    if (box.respawn > 0) {
      box.respawn = Math.max(box.respawn - dt, 0);
      continue;
    }
    if (state.phase !== 'racing') continue;
    const car = state.cars.find((c) => c.finishTick === null && !served.has(c) && Math.hypot(c.x - box.x, c.y - box.y) < reach);
    if (!car) continue;
    served.add(car);
    box.respawn = ITEMS.boxRespawn;
    const item = boxItem(state, car);
    giveItem(car, item);
    state.pickups.push({ car: car.id, x: box.x, y: box.y, item });
  }
}

/**
 * Draw the item a box gives `car` (one number from the seeded PRNG): one of `ITEMS.boxItems`,
 * or the express train with odds growing the further back the car is (never for the leader,
 * rarely for the AI, see `ITEMS.trainOdds`).
 */
export function boxItem(state: GameState, car: CarState): ItemKind {
  const n = ITEMS.boxItems.length;
  const train = trainWeight(state, car);
  const r = nextRandom(state) * (n + train);
  return r < n ? ITEMS.boxItems[Math.floor(r)]! : 'train';
}

/** The express train's weight in `boxItem` for this car (each box item weighs 1). */
export function trainWeight(state: GameState, car: CarState): number {
  if (state.cars.length < 2) return 0;
  const ahead = state.cars.filter((c) => c !== car && c.progress > car.progress).length;
  return ITEMS.trainOdds * (ahead / (state.cars.length - 1)) * (car.ai ? ITEMS.trainAiOdds : 1);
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
    case 'train':
      return car.trainTime;
  }
}

/**
 * Tick down item effects, and use a charge of the held item when the item button goes
 * down (not while it is held, so one press costs one charge). A press while that item's
 * effect is still running does nothing: effects don't stack either. Nor does boost or bump
 * mode on an express train, which ignores both (the charge is kept). The item is gone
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
  car.trainTime = Math.max(car.trainTime - dt, 0);
  car.trainKnockTime = Math.max(car.trainKnockTime - dt, 0);
  const pressed = input.useItem === true;
  let used: ItemKind | null = null;
  if (pressed && !car.useHeld && car.item !== null && effectTime(car, car.item) === 0 && !(isTrain(car) && TRAIN_IGNORES.includes(car.item))) {
    used = car.item;
    activate(car, car.item);
    if (--car.charges === 0) car.item = null;
  }
  car.useHeld = pressed;
  return used;
}

/**
 * The car crossed the finish line: everything it had fired stops (bump mode, boost, armed
 * charges, the express train, the gap between drops), so it can't touch the cars still
 * racing. Effects it suffers itself (shocked, sanded, ...) run out as usual. Mutates `car`.
 */
export function endItems(car: CarState): void {
  car.bumpTime = 0;
  car.boostTime = 0;
  car.sparkTime = 0;
  car.reverseTime = 0;
  car.slowTime = 0;
  car.oilTime = 0;
  car.sandTime = 0;
  car.trainTime = 0;
}

/** Items that do nothing while the car is an express train (see `stepTrain`, `collidePair`). */
const TRAIN_IGNORES: readonly ItemKind[] = ['boost', 'bump'];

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
    case 'train':
      car.trainTime = ITEMS.trainDuration;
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
 * is gone. A car that has finished drives over it without using it up (it is left for the
 * racers). Unhit patches dry up after `ITEMS.dropLife`. Call once per tick after the cars moved.
 */
export function updateDrops(state: GameState, dt: number): void {
  const reach = ITEMS.dropRadius + BODY.radius / 2;
  const grace = ITEMS.dropLife - ITEMS.dropGrace;
  state.drops = state.drops.filter((drop) => {
    drop.life -= dt;
    if (drop.life <= 0) return false;
    if (state.phase !== 'racing') return true;
    const car = state.cars.find(
      (c) => c.finishTick === null && (c.id !== drop.owner || drop.life < grace) && carCircles(c).some((p) => Math.hypot(p.x - drop.x, p.y - drop.y) < reach),
    );
    if (!car) return true;
    if (drop.kind === 'oil') oilCar(state, car);
    else sandCar(car);
    state.dropEvents.push({ kind: drop.kind, car: car.id, x: drop.x, y: drop.y, hit: true });
    return false;
  });
}

/**
 * A car drove into oil: it skids and is spun to a random side, harder the faster it goes (full
 * spin at its own top speed, never past `BUMP.maxSpin`).
 */
export function oilCar(state: GameState, car: CarState): void {
  car.skid = Math.max(car.skid, ITEMS.oilSkid);
  const speed = Math.min(Math.hypot(car.vx, car.vy) / topSpeed(car), 1);
  const side = nextRandom(state) < 0.5 ? -1 : 1;
  const spin = car.spin + side * ITEMS.oilSpin * Math.max(speed, ITEMS.oilMinSpin);
  car.spin = Math.max(-BUMP.maxSpin, Math.min(spin, BUMP.maxSpin));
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

/** True while the car is an express train. */
export function isTrain(car: CarState): boolean {
  return car.trainTime > 0;
}

function approach(value: number, target: number, maxDelta: number): number {
  return value < target ? Math.min(value + maxDelta, target) : Math.max(value - maxDelta, target);
}

/** The car just turned into an express train: its rails start where it is. Mutates `car`. */
export function boardTrain(track: Track, car: CarState): void {
  const here = track.centerline.project(car.x, car.y, car.s, CELL_SIZE);
  car.trainS = here.s;
  car.trainOffset = here.offset;
}

/** Where a train at `s` along the centerline and `offset` sideways of it is (world px). */
export function trainPoint(track: Track, s: number, offset: number): { x: number; y: number } {
  // Sideways along a smoothed normal: the centerline's own heading turns in steps at its
  // corners, which would make a point off it jump
  const line = track.centerline;
  const a = line.pointAt(s - TRAIN_SMOOTH);
  const b = line.pointAt(s + TRAIN_SMOOTH);
  const p = line.pointAt(s);
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: p.x - ((b.y - a.y) / len) * offset, y: p.y + ((b.x - a.x) / len) * offset };
}

/**
 * Move an express train one tick, in place of `stepCar`: along its rails (`trainS`, `trainOffset`,
 * see `boardTrain`) at `ITEMS.trainSpeed` (easing down at the end), the steering only shifting it
 * sideways within `ITEMS.trainLane`, so it can't leave the road; pedals do nothing. It neither
 * skids nor spins (oil, a bump) and sand and slow don't hold it back. Mutates `car`.
 */
export function stepTrain(track: Track, car: CarState, input: DriverInput, dt: number): void {
  car.braking = false; // pedals do nothing on the rails
  const exit = Math.min(car.trainTime / ITEMS.trainExit, 1);
  const target = topSpeed(car) + (ITEMS.trainSpeed - topSpeed(car)) * exit;
  const speed = approach(Math.min(Math.hypot(car.vx, car.vy), ITEMS.trainSpeed), target, ITEMS.trainAccel * dt);

  const lane = ITEMS.trainLane;
  const steer = Math.max(-1, Math.min(input.steer, 1));
  const o = car.trainOffset;
  const offset = Math.abs(o) > lane
    ? approach(o, Math.sign(o) * lane, ITEMS.trainPull * dt)
    : Math.max(-lane, Math.min(o + steer * ITEMS.trainNudge * dt, lane));

  // Off the centerline a step along it is shorter (inside of a bend) or longer: even that out
  const step = speed * dt;
  const from = trainPoint(track, car.trainS, offset);
  const probe = trainPoint(track, car.trainS + step, offset);
  const along = Math.hypot(probe.x - from.x, probe.y - from.y);
  const ds = along > 1e-6 ? step * Math.max(0.3, Math.min(step / along, 3)) : step;
  car.trainS = track.centerline.wrap(car.trainS + ds);
  car.trainOffset = offset;
  const next = trainPoint(track, car.trainS, offset);

  const dx = next.x - car.x;
  const dy = next.y - car.y;
  if (Math.hypot(dx, dy) > 1e-6) {
    const heading = Math.atan2(dy, dx);
    const turn = Math.atan2(Math.sin(heading - car.angle), Math.cos(heading - car.angle));
    car.angle += Math.max(-ITEMS.trainTurn * dt, Math.min(turn, ITEMS.trainTurn * dt));
  }
  // Moving off the road onto the rails (or back after a shove) is no faster than the train
  const jump = Math.hypot(dx, dy);
  const k = jump > step * TRAIN_CATCH_UP ? (step * TRAIN_CATCH_UP) / jump : 1;
  car.vx = (dx * k) / dt;
  car.vy = (dy * k) / dt;
  car.x += dx * k;
  car.y += dy * k;
  car.spin = 0;
  car.skid = 0;
  car.steering = approach(car.steering, steer, CAR.steeringRate * dt);
}

/** Half the stretch (px) of centerline the train's sideways direction is taken over. */
const TRAIN_SMOOTH = 24;

/** Off its rails (just boarded, or shoved), a train moves at most this many times its step to get back on. */
const TRAIN_CATCH_UP = 1.2;

/** A car hit by a train is only knocked again (and reported) once this long (s) has passed. */
const TRAIN_KNOCK_GAP = 0.3;

/**
 * An express train ran into `car`: separated fully (the train doesn't give way), flung
 * sideways off the train's path, and on the first touch knocked into a long skid with a hard
 * spin. `nx, ny` points from the train to the car. Returns true on that first touch (a hit
 * worth an event), false while the car is still being shoved clear.
 */
export function trainHit(train: CarState, car: CarState, nx: number, ny: number, depth: number, torque: number): boolean {
  car.x += nx * depth;
  car.y += ny * depth;
  const closing = (car.vx - train.vx) * nx + (car.vy - train.vy) * ny;
  if (closing >= 0) return false;
  // Sideways relative to the train, away from it (to its right on a dead-centre hit)
  const rx = -Math.sin(train.angle);
  const ry = Math.cos(train.angle);
  const side = Math.sign((car.x - train.x) * rx + (car.y - train.y) * ry) || 1;
  const lateral = (car.vx * rx + car.vy * ry) * side;
  const trainLateral = (train.vx * rx + train.vy * ry) * side;
  const want = trainLateral + ITEMS.trainShove;
  if (lateral < want) {
    car.vx += rx * side * (want - lateral);
    car.vy += ry * side * (want - lateral);
  }
  // Not pushed back through the train either
  const vn = (car.vx - train.vx) * nx + (car.vy - train.vy) * ny;
  if (vn < 0) {
    car.vx -= nx * vn;
    car.vy -= ny * vn;
  }
  if (car.trainKnockTime > 0) return false; // just knocked, being shoved clear
  car.trainKnockTime = TRAIN_KNOCK_GAP;
  car.skid = Math.max(car.skid, ITEMS.trainSkid);
  car.spin = (Math.abs(torque) > 1e-6 ? Math.sign(torque) : side) * BUMP.poweredSpinKick;
  return true;
}
