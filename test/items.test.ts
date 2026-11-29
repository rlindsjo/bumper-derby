import { describe, expect, it } from 'vitest';
import { CAR, stepCar, topSpeed } from '../src/sim/car';
import { BUMP } from '../src/sim/collisions';
import { createGame, stepGame, TICK_RATE } from '../src/sim/game';
import { CAR_CLASSES, STOCK_SPEC, type CarSpec } from '../src/sim/spec';
import { BOX_REACH, ITEMS, dropPatch, oilCar, giveItem, inBumpMode, isSanded, isBoosting, isReverseArmed, isReversed, isShocked, isSlowArmed, isSlowed, isSparkArmed, placeItemBoxes, reversedSteering, shockSteering } from '../src/sim/items';
import { nextRandom } from '../src/sim/random';
import { isOnRoad, parseTrack } from '../src/sim/track';
import { TRACKS } from '../src/tracks/tracks';
import { forwardSpeed, type BumpEvent, type CarState, type DriverInput, type GameState, type ContactEvent } from '../src/sim/types';
import { realSurfaceMasks, track1 } from './helpers';

const track = track1();
const COAST: DriverInput = { throttle: false, brake: false, steer: 0 };
const FIRE: DriverInput = { ...COAST, useItem: true };

function step(state: GameState, input: DriverInput, ticks = 1): void {
  for (let t = 0; t < ticks; t++) stepGame(track, state, new Map(state.cars.map((c) => [c.id, input])));
}

/** A car placed on the start straight (runs east along y = start.y). */
function carAt(id: string, x: number, dy: number, angle: number, speed: number): CarState {
  const car = createGame(track, [id]).cars[0]!;
  Object.assign(car, { x, y: track.start.y + dy, angle, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed });
  return car;
}

/** A race where every car holds bump mode with full charges. */
function armedGame(countdown: number): GameState {
  const state = createGame(track, ['a'], { countdown });
  for (const car of state.cars) giveItem(car, 'bump');
  return state;
}

describe('bump mode charges', () => {
  it('cars start with an empty item slot (items come from item boxes)', () => {
    const state = createGame(track, ['a', 'b']);
    for (const car of state.cars) {
      expect(car.item).toBeNull();
      expect(car.charges).toBe(0);
      expect(inBumpMode(car)).toBe(false);
    }
  });

  it('a press fires one charge for the bump duration; holding the button fires no more', () => {
    const state = armedGame(0);
    const car = state.cars[0]!;
    step(state, FIRE);
    expect(car.charges).toBe(ITEMS.charges.bump - 1);
    expect(inBumpMode(car)).toBe(true);
    step(state, FIRE, Math.round(ITEMS.bumpDuration * TICK_RATE) + 30); // held past the end
    expect(inBumpMode(car)).toBe(false);
    expect(car.charges).toBe(ITEMS.charges.bump - 1);
  });

  it('a press while bump mode is running is ignored, and charges run out', () => {
    const state = armedGame(0);
    const car = state.cars[0]!;
    step(state, FIRE);
    step(state, COAST);
    step(state, FIRE); // still running: no second charge
    expect(car.charges).toBe(ITEMS.charges.bump - 1);
    for (let i = 0; i < ITEMS.charges.bump + 2; i++) {
      step(state, COAST, Math.round(ITEMS.bumpDuration * TICK_RATE) + 1);
      step(state, FIRE);
    }
    expect(car.charges).toBe(0);
    expect(car.item).toBeNull(); // used up: the slot is free for the next item
  });

  it('cannot be fired on the grid or while held for a jump start', () => {
    const state = armedGame(1);
    const car = state.cars[0]!;
    step(state, { ...FIRE, throttle: true }, TICK_RATE); // revving and firing on the grid
    expect(car.charges).toBe(ITEMS.charges.bump);
    step(state, FIRE, 10); // GO, but held for the jump start
    expect(car.penalty).toBeGreaterThan(0);
    expect(car.charges).toBe(ITEMS.charges.bump);
    expect(inBumpMode(car)).toBe(false);
  });
});

describe('holding items', () => {
  it('does not stack: a new item replaces the held one, with full charges', () => {
    const car = createGame(track, ['a']).cars[0]!;
    giveItem(car, 'boost');
    car.charges = 1;
    giveItem(car, 'bump');
    expect(car).toMatchObject({ item: 'bump', charges: ITEMS.charges.bump });
  });

  it('a free slot takes an item with full charges', () => {
    const car = createGame(track, ['a']).cars[0]!;
    giveItem(car, 'bump');
    expect(car).toMatchObject({ item: 'bump', charges: ITEMS.charges.bump });
  });

  it('a replaced item\'s running effect goes on', () => {
    const car = createGame(track, ['a']).cars[0]!;
    giveItem(car, 'boost');
    car.boostTime = 1;
    giveItem(car, 'oil');
    expect(car).toMatchObject({ item: 'oil', boostTime: 1 });
  });

  it('pressing with nothing held does nothing', () => {
    const state = createGame(track, ['a'], { countdown: 0 });
    const car = state.cars[0]!;
    step(state, FIRE);
    expect(inBumpMode(car)).toBe(false);
  });
});

describe('bump mode hits', () => {
  /**
   * b T-bones a stationary a at 100 px/s (a medium hit), optionally in bump mode and with a
   * already finished. Returns how a was knocked about.
   */
  function tBone(powered: boolean, finished = false): { target: CarState; hitter: CarState; skid: number; spin: number; events: BumpEvent[] } {
    const target = carAt('a', 2000, 0, 0, 0);
    if (finished) target.finishTick = 0;
    const hitter = carAt('b', 2000, -40, Math.PI / 2, 100);
    if (powered) hitter.bumpTime = ITEMS.bumpDuration;
    const state = { ...createGame(track, [], { countdown: 0 }), cars: [target, hitter] };
    let skid = 0;
    let spin = 0;
    const events: BumpEvent[] = [];
    for (let t = 0; t < 40; t++) {
      stepGame(track, state, new Map());
      skid = Math.max(skid, target.skid);
      spin = Math.max(spin, Math.abs(target.spin));
      events.push(...state.bumps);
    }
    return { target, hitter, skid, spin, events };
  }

  it('make the car that is hit skid longer, spin harder and fly further', () => {
    const normal = tBone(false);
    const powered = tBone(true);
    expect(powered.skid).toBeGreaterThanOrEqual(BUMP.poweredMinSkid);
    expect(powered.skid).toBeGreaterThan(normal.skid);
    expect(powered.spin).toBeGreaterThan(normal.spin * 1.5);
    const pushed = (r: { target: CarState }) => r.target.y - track.start.y;
    expect(pushed(powered)).toBeGreaterThan(pushed(normal) + 20);
  });

  it('leave the car in bump mode with full grip', () => {
    expect(tBone(true).hitter.skid).toBe(0);
  });

  it('are flagged as powered in the bump events', () => {
    expect(tBone(false).events.filter((e) => e.kind === 'car').every((e) => !e.powered)).toBe(true);
    expect(tBone(true).events.find((e) => e.kind === 'car')?.powered).toBe(true);
  });

  it('use up the charge on a finished car too: it is an obstacle to avoid, not cleared out of the way', () => {
    const { target, hitter, skid } = tBone(true, true);
    expect(inBumpMode(hitter)).toBe(false);
    expect(skid).toBeGreaterThanOrEqual(BUMP.poweredMinSkid);
    expect(target.y - track.start.y).toBeGreaterThan(20);
  });

  it('do not skid a car that is only nudged', () => {
    const a = carAt('a', 2000, 0, 0, 0);
    const b = carAt('b', 2040, 0, Math.PI, 20); // creeping into a
    b.bumpTime = ITEMS.bumpDuration;
    const state = { ...createGame(track, [], { countdown: 0 }), cars: [a, b] };
    step(state, COAST, 10);
    expect(a.skid).toBe(0);
    expect(inBumpMode(b)).toBe(true); // a nudge doesn't use it up
  });

  it('end bump mode at the first real hit', () => {
    expect(inBumpMode(tBone(true).hitter)).toBe(false);
  });

  it('knock only the first car about when ramming into a heap', () => {
    // b drives east into a, then (no longer powered) into c right behind it
    const b = carAt('b', 1900, 0, 0, 250);
    const a = carAt('a', 1950, 0, 0, 0);
    const c = carAt('c', 2000, 0, 0, 0);
    b.bumpTime = ITEMS.bumpDuration;
    const state = { ...createGame(track, [], { countdown: 0 }), cars: [b, a, c] };
    let poweredHits = 0;
    for (let t = 0; t < 60; t++) {
      stepGame(track, state, new Map());
      poweredHits += state.bumps.filter((e) => e.kind === 'car' && e.powered).length;
    }
    expect(poweredHits).toBe(1);
    expect(inBumpMode(b)).toBe(false);
  });

  it('knock both cars about and end both when two cars in bump mode collide', () => {
    const a = carAt('a', 2000, 0, 0, 120);
    const b = carAt('b', 2050, 0, Math.PI, 120);
    a.bumpTime = b.bumpTime = ITEMS.bumpDuration;
    const state = { ...createGame(track, [], { countdown: 0 }), cars: [a, b] };
    let skidA = 0;
    let skidB = 0;
    for (let t = 0; t < 20; t++) {
      stepGame(track, state, new Map());
      skidA = Math.max(skidA, a.skid);
      skidB = Math.max(skidB, b.skid);
    }
    expect(skidA).toBeGreaterThanOrEqual(BUMP.poweredMinSkid);
    expect(skidB).toBeGreaterThanOrEqual(BUMP.poweredMinSkid);
    expect(inBumpMode(a) || inBumpMode(b)).toBe(false);
  });
});

describe('boost', () => {
  const FULL: DriverInput = { throttle: true, brake: false, steer: 0 };
  const boostTicks = Math.round(ITEMS.boostDuration * TICK_RATE);

  /** Drive a car in open space (no walls) for some ticks with stepCar alone. */
  function drive(car: CarState, input: DriverInput, ticks: number, onRoad = true): void {
    for (let t = 0; t < ticks; t++) {
      car.boostTime = Math.max(car.boostTime - 1 / TICK_RATE, 0); // as updateItems does
      stepCar(car, input, 1 / TICK_RATE, onRoad);
    }
  }

  function cruising(): CarState {
    const car = carAt('a', 1000, 0, 0, CAR.maxSpeed);
    return car;
  }

  it('a press uses one charge for the boost duration', () => {
    const state = createGame(track, ['a'], { countdown: 0 });
    const car = state.cars[0]!;
    car.item = null;
    giveItem(car, 'boost');
    step(state, FIRE);
    expect(isBoosting(car)).toBe(true);
    expect(car.charges).toBe(ITEMS.charges.boost - 1);
    step(state, FIRE, boostTicks + 5); // held: no second charge
    expect(isBoosting(car)).toBe(false);
    expect(car.charges).toBe(ITEMS.charges.boost - 1);
  });

  it('lifts the car well past its normal top speed', () => {
    const car = cruising();
    car.boostTime = ITEMS.boostDuration;
    drive(car, FULL, boostTicks - 1);
    expect(forwardSpeed(car)).toBeGreaterThan(CAR.maxSpeed * 1.3);
    expect(forwardSpeed(car)).toBeLessThanOrEqual(CAR.boostMaxSpeed);
  });

  it('pushes the car on without throttle, but the brakes still work', () => {
    const coasting = cruising();
    coasting.boostTime = ITEMS.boostDuration;
    drive(coasting, COAST, 30);
    expect(forwardSpeed(coasting)).toBeGreaterThan(CAR.maxSpeed);

    const braking = cruising();
    braking.boostTime = ITEMS.boostDuration;
    drive(braking, { ...COAST, brake: true }, 30);
    expect(forwardSpeed(braking)).toBeLessThan(CAR.maxSpeed);
  });

  it('also works off the road', () => {
    const car = carAt('a', 1000, 0, 0, CAR.offRoadMaxSpeed);
    car.boostTime = ITEMS.boostDuration;
    drive(car, FULL, 30, false);
    expect(forwardSpeed(car)).toBeGreaterThan(CAR.offRoadMaxSpeed + 100);
  });

  it('wears off and the car slows back to its normal top speed', () => {
    const car = cruising();
    car.boostTime = ITEMS.boostDuration;
    drive(car, FULL, boostTicks + TICK_RATE * 2);
    expect(forwardSpeed(car)).toBeCloseTo(CAR.maxSpeed, 0);
  });

  it('does not beat a skid: a knocked car stays slow', () => {
    const car = cruising();
    car.boostTime = ITEMS.boostDuration;
    car.skid = 1;
    drive(car, FULL, 30);
    expect(forwardSpeed(car)).toBeLessThanOrEqual(CAR.maxSpeed);
  });
});

describe('spark', () => {
  const sparkTicks = Math.round(ITEMS.sparkDuration * TICK_RATE);
  const shockTicks = Math.round(ITEMS.shockDuration * TICK_RATE);

  /** Run cars with no input for some ticks, collecting zap events. */
  function run(cars: CarState[], ticks: number, seed = 1): { state: GameState; zaps: ContactEvent[] } {
    const state = { ...createGame(track, [], { countdown: 0, seed }), cars };
    const zaps: ContactEvent[] = [];
    for (let t = 0; t < ticks; t++) {
      stepGame(track, state, new Map());
      zaps.push(...state.contacts);
    }
    return { state, zaps };
  }

  it('a press arms one charge for the spark duration, which runs out if nobody is touched', () => {
    const state = createGame(track, ['a'], { countdown: 0 });
    const car = state.cars[0]!;
    giveItem(car, 'spark');
    step(state, FIRE);
    expect(car.charges).toBe(ITEMS.charges.spark - 1);
    expect(isSparkArmed(car)).toBe(true);
    step(state, COAST, sparkTicks + 1);
    expect(isSparkArmed(car)).toBe(false);
    expect(isShocked(car)).toBe(false);
  });

  it('shocks the car it touches, even softly, and is used up; the armed car is fine', () => {
    const a = carAt('a', 2000, 0, 0, 0);
    const b = carAt('b', 2040, 0, Math.PI, 20); // creeping into a
    b.sparkTime = ITEMS.sparkDuration;
    const { zaps } = run([a, b], 10);
    expect(isShocked(a)).toBe(true);
    expect(isShocked(b)).toBe(false);
    expect(isSparkArmed(b)).toBe(false);
    expect(zaps).toHaveLength(1);
    expect(zaps[0]).toMatchObject({ from: 'b', to: 'a' });
  });

  it('stays armed when it touches a car that has finished (an obstacle, out of the race)', () => {
    const a = carAt('a', 2000, 0, 0, 0);
    a.finishTick = 0;
    const b = carAt('b', 2040, 0, Math.PI, 20); // creeping into a
    b.sparkTime = ITEMS.sparkDuration;
    const { zaps } = run([a, b], 10);
    expect(isShocked(a)).toBe(false);
    expect(isSparkArmed(b)).toBe(true);
    expect(zaps).toEqual([]);
  });

  it('also goes off when another car drives into the armed car (defence)', () => {
    const a = carAt('a', 2000, 0, 0, 200); // rams b from behind
    const b = carAt('b', 2060, 0, 0, 0);
    b.sparkTime = ITEMS.sparkDuration;
    run([a, b], 20);
    expect(isShocked(a)).toBe(true);
    expect(isSparkArmed(b)).toBe(false);
  });

  it('shocks only the first car when ramming into a heap', () => {
    const b = carAt('b', 1900, 0, 0, 250);
    const a = carAt('a', 1950, 0, 0, 0);
    const c = carAt('c', 2000, 0, 0, 0);
    b.sparkTime = ITEMS.sparkDuration;
    const { zaps } = run([b, a, c], 60);
    expect(zaps.map((z) => z.to)).toEqual(['a']);
    expect(isShocked(c)).toBe(false);
  });

  it('two armed cars touching shock each other and both charges are used', () => {
    const a = carAt('a', 2000, 0, 0, 60);
    const b = carAt('b', 2050, 0, Math.PI, 60);
    a.sparkTime = b.sparkTime = ITEMS.sparkDuration;
    const { zaps } = run([a, b], 20);
    expect(isShocked(a) && isShocked(b)).toBe(true);
    expect(isSparkArmed(a) || isSparkArmed(b)).toBe(false);
    expect(zaps).toHaveLength(2);
  });

  it('makes a shocked car jerk its steering about for the shock duration, then lets go', () => {
    const state = createGame(track, ['a'], { countdown: 0 });
    const car = state.cars[0]!;
    car.shockTime = ITEMS.shockDuration;
    const steers: number[] = [];
    for (let t = 0; t <= shockTicks; t++) steers.push(shockSteering(state, car, COAST, 1 / TICK_RATE).steer);
    expect(Math.max(...steers)).toBeGreaterThan(0.6);
    expect(Math.min(...steers)).toBeLessThan(-0.6);
    // Changes direction several times: it shakes, not just pulls one way
    const flips = steers.filter((v, i) => i > 0 && Math.sign(v) !== Math.sign(steers[i - 1]!)).length;
    expect(flips).toBeGreaterThanOrEqual(3);
    expect(isShocked(car)).toBe(false);
    expect(car.shockSteer).toBe(0);
    const rng = state.rng;
    expect(shockSteering(state, car, { ...COAST, steer: 0.3 }, 1 / TICK_RATE).steer).toBe(0.3);
    expect(state.rng).toBe(rng); // unshocked cars draw no random numbers
  });

  it('knocks a straight-driving car off its line', () => {
    const drive = (shocked: boolean) => {
      const car = carAt('a', 1500, 0, 0, 300);
      if (shocked) car.shockTime = ITEMS.shockDuration;
      const state = { ...createGame(track, [], { countdown: 0 }), cars: [car] };
      let worst = 0;
      for (let t = 0; t < 40; t++) {
        stepGame(track, state, new Map([['a', { throttle: true, brake: false, steer: 0 }]]));
        worst = Math.max(worst, Math.abs(Math.atan2(Math.sin(car.angle), Math.cos(car.angle))));
      }
      return worst;
    };
    expect(drive(false)).toBeLessThan(0.01);
    expect(drive(true)).toBeGreaterThan(0.15);
  });

  it('jerks the same way for the same seed', () => {
    const angles = (seed: number) => {
      const a = carAt('a', 1500, 0, 0, 300);
      a.shockTime = ITEMS.shockDuration;
      const state = { ...createGame(track, [], { countdown: 0, seed }), cars: [a] };
      return Array.from({ length: 60 }, () => (stepGame(track, state, new Map()), a.angle));
    };
    expect(angles(7)).toEqual(angles(7));
    expect(angles(7)).not.toEqual(angles(8));
  });
});

describe('reverse', () => {
  const reversedTicks = Math.round(ITEMS.reversedDuration * TICK_RATE);

  /** Run cars with the given input for some ticks, collecting contact events. */
  function run(cars: CarState[], ticks: number, input = COAST): { state: GameState; contacts: ContactEvent[] } {
    const state = { ...createGame(track, [], { countdown: 0 }), cars };
    const contacts: ContactEvent[] = [];
    for (let t = 0; t < ticks; t++) {
      stepGame(track, state, new Map(cars.map((c) => [c.id, input])));
      contacts.push(...state.contacts);
    }
    return { state, contacts };
  }

  it('comes from item boxes with its charges', () => {
    expect(ITEMS.boxItems).toContain('reverse');
    const car = createGame(track, ['a']).cars[0]!;
    giveItem(car, 'reverse');
    expect(car.charges).toBe(ITEMS.charges.reverse);
  });

  it('a press arms one charge for the reverse duration, which runs out if nobody is touched', () => {
    const state = createGame(track, ['a'], { countdown: 0 });
    const car = state.cars[0]!;
    giveItem(car, 'reverse');
    step(state, FIRE);
    expect(car.charges).toBe(ITEMS.charges.reverse - 1);
    expect(isReverseArmed(car)).toBe(true);
    step(state, COAST, Math.round(ITEMS.reverseDuration * TICK_RATE) + 1);
    expect(isReverseArmed(car)).toBe(false);
    expect(isReversed(car)).toBe(false);
  });

  it('swaps the steering of the car it touches, even softly, and is used up', () => {
    const a = carAt('a', 2000, 0, 0, 0);
    const b = carAt('b', 2040, 0, Math.PI, 20); // creeping into a
    b.reverseTime = ITEMS.reverseDuration;
    const { contacts } = run([a, b], 10);
    expect(isReversed(a)).toBe(true);
    expect(isReversed(b)).toBe(false);
    expect(isReverseArmed(b)).toBe(false);
    expect(contacts).toEqual([expect.objectContaining({ kind: 'reverse', from: 'b', to: 'a' })]);
  });

  it('also goes off when another car drives into the armed car, and only on the first one', () => {
    const a = carAt('a', 1900, 0, 0, 250); // rams b from behind, pushing it into c
    const b = carAt('b', 1950, 0, 0, 0);
    const c = carAt('c', 2000, 0, 0, 0);
    b.reverseTime = ITEMS.reverseDuration;
    const { contacts } = run([a, b, c], 60);
    expect(contacts.map((e) => e.to)).toEqual(['a']);
    expect(isReversed(c)).toBe(false);
  });

  it('two armed cars each get the other one\'s effect', () => {
    const a = carAt('a', 2000, 0, 0, 60);
    const b = carAt('b', 2050, 0, Math.PI, 60);
    a.reverseTime = ITEMS.reverseDuration;
    b.sparkTime = ITEMS.sparkDuration;
    const { contacts } = run([a, b], 20);
    expect(isShocked(a) && !isReversed(a)).toBe(true);
    expect(isReversed(b) && !isShocked(b)).toBe(true);
    expect(isReverseArmed(a) || isSparkArmed(b)).toBe(false);
    expect(contacts.map((e) => e.kind).sort()).toEqual(['reverse', 'spark']);
  });

  it('swaps left and right for the reversed duration, then lets go', () => {
    const car = createGame(track, ['a'], { countdown: 0 }).cars[0]!;
    car.reversedTime = ITEMS.reversedDuration;
    const right = { ...COAST, steer: 0.7 };
    expect(reversedSteering(car, right, 1 / TICK_RATE).steer).toBe(-0.7);
    for (let t = 1; t <= reversedTicks; t++) reversedSteering(car, right, 1 / TICK_RATE);
    expect(isReversed(car)).toBe(false);
    expect(reversedSteering(car, right, 1 / TICK_RATE).steer).toBe(0.7);
  });

  it('makes a car steered right turn left in the race', () => {
    const turn = (reversed: boolean) => {
      const car = carAt('a', 1500, 0, 0, 200);
      if (reversed) car.reversedTime = ITEMS.reversedDuration;
      run([car], 20, { throttle: true, brake: false, steer: 1 });
      return Math.atan2(Math.sin(car.angle), Math.cos(car.angle));
    };
    expect(turn(false)).toBeGreaterThan(0.1); // +angle = clockwise on screen = right
    expect(turn(true)).toBeLessThan(-0.1);
  });
});

describe('slow', () => {
  const crawl = CAR.maxSpeed * ITEMS.slowedSpeed;

  /** Run cars with the given input for some ticks, collecting contact events. */
  function run(cars: CarState[], ticks: number, input = COAST): { state: GameState; contacts: ContactEvent[] } {
    const state = { ...createGame(track, [], { countdown: 0 }), cars };
    const contacts: ContactEvent[] = [];
    for (let t = 0; t < ticks; t++) {
      stepGame(track, state, new Map(cars.map((c) => [c.id, input])));
      contacts.push(...state.contacts);
    }
    return { state, contacts };
  }

  it('comes from item boxes with its charges', () => {
    expect(ITEMS.boxItems).toContain('slow');
    const car = createGame(track, ['a']).cars[0]!;
    giveItem(car, 'slow');
    expect(car.charges).toBe(ITEMS.charges.slow);
  });

  it('a press arms one charge for the slow duration, which runs out if nobody is touched', () => {
    const state = createGame(track, ['a'], { countdown: 0 });
    const car = state.cars[0]!;
    giveItem(car, 'slow');
    step(state, FIRE);
    expect(car.charges).toBe(ITEMS.charges.slow - 1);
    expect(isSlowArmed(car)).toBe(true);
    step(state, COAST, Math.round(ITEMS.slowDuration * TICK_RATE) + 1);
    expect(isSlowArmed(car)).toBe(false);
    expect(isSlowed(car)).toBe(false);
  });

  it('slows the car it touches, even softly, and is used up', () => {
    const a = carAt('a', 2000, 0, 0, 0);
    const b = carAt('b', 2040, 0, Math.PI, 20); // creeping into a
    b.slowTime = ITEMS.slowDuration;
    const { contacts } = run([a, b], 10);
    expect(isSlowed(a)).toBe(true);
    expect(isSlowed(b)).toBe(false);
    expect(isSlowArmed(b)).toBe(false);
    expect(contacts).toEqual([expect.objectContaining({ kind: 'slow', from: 'b', to: 'a' })]);
  });

  it('also goes off when another car drives into the armed car, and only on the first one', () => {
    const a = carAt('a', 1900, 0, 0, 250); // rams b from behind, pushing it into c
    const b = carAt('b', 1950, 0, 0, 0);
    const c = carAt('c', 2000, 0, 0, 0);
    b.slowTime = ITEMS.slowDuration;
    const { contacts } = run([a, b, c], 60);
    expect(contacts.map((e) => e.to)).toEqual(['a']);
    expect(isSlowed(c)).toBe(false);
  });

  it('two armed cars each get the other one\'s effect', () => {
    const a = carAt('a', 2000, 0, 0, 60);
    const b = carAt('b', 2050, 0, Math.PI, 60);
    a.slowTime = ITEMS.slowDuration;
    b.reverseTime = ITEMS.reverseDuration;
    run([a, b], 20);
    expect(isReversed(a) && !isSlowed(a)).toBe(true);
    expect(isSlowed(b) && !isReversed(b)).toBe(true);
  });

  it('a slowed car at full throttle crawls, brought down quickly from top speed', () => {
    const car = carAt('a', 1500, 0, 0, CAR.maxSpeed);
    car.slowedTime = ITEMS.slowedDuration;
    run([car], TICK_RATE, { throttle: true, brake: false, steer: 0 });
    expect(forwardSpeed(car)).toBeCloseTo(crawl, 0);
  });

  it('caps a boost too', () => {
    const car = carAt('a', 1500, 0, 0, crawl);
    car.slowedTime = ITEMS.slowedDuration;
    car.boostTime = ITEMS.boostDuration;
    for (let t = 0; t < 30; t++) stepCar(car, COAST, 1 / TICK_RATE, true);
    expect(forwardSpeed(car)).toBeLessThanOrEqual(crawl + 1e-9);
  });

  it('wears off after the slowed duration and the car speeds up again', () => {
    const car = carAt('a', 600, 0, 0, crawl);
    car.slowedTime = ITEMS.slowedDuration;
    const gas = { throttle: true, brake: false, steer: 0 };
    run([car], Math.round(ITEMS.slowedDuration * TICK_RATE) - 1, gas);
    expect(isSlowed(car)).toBe(true);
    expect(forwardSpeed(car)).toBeLessThanOrEqual(crawl + 1e-9);
    run([car], 30, gas);
    expect(isSlowed(car)).toBe(false);
    expect(forwardSpeed(car)).toBeGreaterThan(crawl + 50);
  });
});

describe('oil and sand drops', () => {
  const GAS: DriverInput = { throttle: true, brake: false, steer: 0 };

  /** A racing game with the given cars (positioned with carAt). */
  function race(cars: CarState[]): GameState {
    return { ...createGame(track, [], { countdown: 0 }), cars };
  }

  function run(state: GameState, ticks: number, input = COAST): GameState['dropEvents'] {
    const events: GameState['dropEvents'] = [];
    for (let t = 0; t < ticks; t++) {
      stepGame(track, state, new Map(state.cars.map((c) => [c.id, input])));
      events.push(...state.dropEvents);
    }
    return events;
  }

  it.each(['oil', 'sand'] as const)('%s comes from item boxes with its charges', (kind) => {
    expect(ITEMS.boxItems).toContain(kind);
    const car = createGame(track, ['a']).cars[0]!;
    giveItem(car, kind);
    expect(car.charges).toBe(ITEMS.charges[kind]);
  });

  it('a press drops one patch behind the car; a second press needs a short gap', () => {
    const car = carAt('a', 1500, 0, 0, 0);
    giveItem(car, 'oil');
    const state = race([car]);
    const events = run(state, 1, FIRE);
    expect(state.drops).toEqual([expect.objectContaining({ kind: 'oil', owner: 'a', life: ITEMS.dropLife - 1 / TICK_RATE })]);
    expect(state.drops[0]!.x).toBeCloseTo(1500 - ITEMS.dropBehind, 0);
    expect(events).toEqual([expect.objectContaining({ kind: 'oil', car: 'a', hit: false })]);
    expect(car.charges).toBe(ITEMS.charges.oil - 1);
    run(state, 1);
    run(state, 1, FIRE); // too soon
    expect(state.drops).toHaveLength(1);
    run(state, Math.round(ITEMS.dropGap * TICK_RATE));
    run(state, 1, FIRE);
    expect(state.drops).toHaveLength(2);
    expect(car.charges).toBe(ITEMS.charges.oil - 2);
  });

  it('the dropping car drives off without hitting its own patch', () => {
    const car = carAt('a', 1500, 0, 0, 200);
    giveItem(car, 'oil');
    const state = race([car]);
    run(state, 1, { ...GAS, useItem: true });
    run(state, 60, GAS);
    expect(state.drops).toHaveLength(1);
    expect(car.skid).toBe(0);
  });

  it('oil makes the first car driving into it skid and spin, then it is gone', () => {
    const a = carAt('a', 1500, 0, 0, 300);
    const b = carAt('b', 1440, 0, 0, 300); // right behind it, on the same line
    const state = race([a, b]);
    state.drops.push({ kind: 'oil', x: 1600, y: track.start.y, life: ITEMS.dropLife, owner: 'x', seed: 0.5 });
    const events = run(state, 40, GAS);
    expect(events).toEqual([expect.objectContaining({ kind: 'oil', car: 'a', hit: true })]);
    expect(state.drops).toEqual([]);
    expect(a.skid).toBeGreaterThan(0);
    expect(b.x).toBeGreaterThan(1650); // b drove over the spot too...
    expect(b.skid).toBe(0); // ...but it worked only once
  });

  it('a car that has finished drives over a patch without using it up (it is left for the racers)', () => {
    const a = carAt('a', 1500, 0, 0, 300);
    a.finishTick = 0;
    const state = race([a, carAt('b', 600, 0, 0, 0)]); // b still racing, so the race goes on
    state.drops.push({ kind: 'oil', x: 1600, y: track.start.y, life: ITEMS.dropLife, owner: 'x', seed: 0.5 });
    const events = run(state, 40, GAS);
    expect(a.x).toBeGreaterThan(1650);
    expect(a.skid).toBe(0);
    expect(events).toEqual([]);
    expect(state.drops).toHaveLength(1);
  });

  it('oil spins a fast car harder than a crawling one', () => {
    const spin = (speed: number) => {
      const car = carAt('a', 1500, 0, 0, speed);
      const state = race([car]);
      state.drops.push({ kind: 'oil', x: 1500, y: track.start.y, life: ITEMS.dropLife, owner: 'x', seed: 0 });
      run(state, 1);
      return Math.abs(car.spin);
    };
    expect(spin(CAR.maxSpeed)).toBeGreaterThan(ITEMS.oilSpin * 0.8);
    expect(spin(20)).toBeLessThan(ITEMS.oilSpin * 0.5);
    expect(spin(20)).toBeGreaterThan(0);
  });

  it('oil spins every car type equally hard at its own top speed', () => {
    const spin = (spec: CarSpec) => {
      const car = carAt('a', 1500, 0, 0, 0);
      car.spec = { ...spec };
      car.vx = topSpeed(car);
      const state = race([car]);
      state.rng = 3;
      oilCar(state, car);
      return Math.abs(car.spin);
    };
    for (const c of CAR_CLASSES) expect(spin(c.spec), c.id).toBeCloseTo(spin(STOCK_SPEC), 9);
  });

  it('oil never spins a car past BUMP.maxSpin, even one already spinning', () => {
    const car = carAt('a', 1500, 0, 0, CAR.maxSpeed);
    const state = race([car]);
    for (const spin of [BUMP.maxSpin * 0.8, -BUMP.maxSpin * 0.8]) {
      for (let seed = 0; seed < 8; seed++) { // both sides of the random draw
        state.rng = seed;
        car.spin = spin;
        oilCar(state, car);
        expect(Math.abs(car.spin)).toBeLessThanOrEqual(BUMP.maxSpin);
      }
    }
  });

  it('sand bogs a car down hard, then it speeds up again', () => {
    const car = carAt('a', 1500, 0, 0, CAR.maxSpeed);
    const state = race([car]);
    state.drops.push({ kind: 'sand', x: 1520, y: track.start.y, life: ITEMS.dropLife, owner: 'x', seed: 0.3 });
    run(state, 2, GAS);
    expect(isSanded(car)).toBe(true);
    expect(state.drops).toEqual([]);
    run(state, 20, GAS);
    expect(forwardSpeed(car)).toBeCloseTo(CAR.maxSpeed * ITEMS.sandedSpeed, 0); // in a third of a second
    run(state, Math.round(ITEMS.sandedDuration * TICK_RATE) + 40, GAS);
    expect(isSanded(car)).toBe(false);
    expect(forwardSpeed(car)).toBeGreaterThan(CAR.maxSpeed * ITEMS.sandedSpeed + 50);
  });

  it('sand caps a boost too', () => {
    const car = carAt('a', 1500, 0, 0, 200);
    car.sandedTime = ITEMS.sandedDuration;
    car.boostTime = ITEMS.boostDuration;
    for (let t = 0; t < 30; t++) stepCar(car, COAST, 1 / TICK_RATE, true);
    expect(forwardSpeed(car)).toBeLessThanOrEqual(CAR.maxSpeed * ITEMS.sandedSpeed + 1e-9);
  });

  it('an unhit patch dries up after its life', () => {
    const state = race([carAt('a', 600, 0, 0, 0)]);
    state.drops.push({ kind: 'sand', x: 1800, y: track.start.y, life: ITEMS.dropLife, owner: 'a', seed: 0 });
    run(state, Math.round(ITEMS.dropLife * TICK_RATE) - 1);
    expect(state.drops).toHaveLength(1);
    run(state, 2);
    expect(state.drops).toEqual([]);
  });

  it('can catch its own car once the grace time is over (next lap, or reversing into it)', () => {
    const car = carAt('a', 1500, 0, 0, 0);
    const state = race([car]);
    state.drops.push({ kind: 'oil', x: 1500, y: track.start.y, life: ITEMS.dropLife, owner: 'a', seed: 0 });
    run(state, Math.round(ITEMS.dropGrace * TICK_RATE) - 1);
    expect(state.drops).toHaveLength(1);
    run(state, 2);
    expect(state.drops).toEqual([]);
    expect(car.skid).toBeGreaterThan(0);
  });

  it('keeps at most maxDrops on the track: a new one makes the oldest go', () => {
    const car = carAt('a', 1500, 0, 0, 0);
    const state = race([car]);
    for (let i = 0; i < ITEMS.maxDrops + 2; i++) {
      car.x = 100 + i * 100;
      dropPatch(state, car, 'sand');
    }
    expect(state.drops).toHaveLength(ITEMS.maxDrops);
    expect(state.drops[0]!.x).toBeCloseTo(100 + 2 * 100 - ITEMS.dropBehind);
  });

  it('plays out the same from the same seed', () => {
    const play = () => {
      const a = carAt('a', 1500, 0, 0, 300);
      const state = race([a]);
      giveItem(a, 'oil');
      dropPatch(state, a, 'oil');
      state.drops[0]!.x = 1650;
      state.drops[0]!.y = track.start.y;
      run(state, 60, GAS);
      return { x: a.x, y: a.y, angle: a.angle, spin: a.spin, rng: state.rng };
    };
    expect(play()).toEqual(play());
  });
});

describe('item boxes', () => {
  /** A racing game with car a parked on the first box, its slot empty. */
  function onBox(seed = 1) {
    const state = createGame(track, ['a', 'b'], { countdown: 0, seed });
    state.phase = 'racing';
    const [a, b] = state.cars as [CarState, CarState];
    const box = state.itemBoxes[0]!;
    Object.assign(a, { x: box.x, y: box.y, vx: 0, vy: 0, item: null, charges: 0 });
    Object.assign(b, { x: box.x + 2000, y: box.y }); // out of the way
    return { state, a, b, box };
  }

  it.each(TRACKS.map((t) => [t.name, t] as const))('are placed across the road, fully on it, on %s', (_name, def) => {
    const t = parseTrack(def.map, realSurfaceMasks());
    const boxes = placeItemBoxes(t);
    expect(boxes.length).toBeGreaterThanOrEqual(ITEMS.boxRows.length * 2);
    for (const b of boxes) {
      for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        expect(isOnRoad(t, b.x + dx * ITEMS.boxRadius, b.y + dy * ITEMS.boxRadius)).toBe(true);
      }
    }
  });

  it('give a car with an empty slot an item with full charges and break', () => {
    const { state, a, box } = onBox();
    step(state, COAST);
    expect(a.item).not.toBeNull();
    expect(a.charges).toBe(ITEMS.charges[a.item!]);
    expect(box.respawn).toBeGreaterThan(0);
    expect(state.pickups).toEqual([{ car: 'a', x: box.x, y: box.y, item: a.item }]);
    step(state, COAST);
    expect(state.pickups).toEqual([]); // events only last one tick
  });

  it('replace the item of a car that already holds one', () => {
    const fresh = onBox();
    step(fresh.state, COAST);
    const drawn = fresh.a.item!; // what the same seed gives an empty slot
    const { state, a, box } = onBox();
    giveItem(a, drawn === 'bump' ? 'boost' : 'bump');
    a.charges = 1;
    step(state, COAST);
    expect(a).toMatchObject({ item: drawn, charges: ITEMS.charges[drawn] });
    expect(box.respawn).toBeGreaterThan(0);
    expect(state.pickups).toEqual([{ car: 'a', x: box.x, y: box.y, item: drawn }]);
  });

  it('give a car driving between two boxes of a row only one of them', () => {
    const { state, a } = onBox();
    const boxes = state.itemBoxes;
    const i = boxes.findIndex((b, j) => j > 0 && Math.hypot(b.x - boxes[j - 1]!.x, b.y - boxes[j - 1]!.y) < 2 * BOX_REACH);
    const [p, q] = [boxes[i - 1]!, boxes[i]!];
    Object.assign(a, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
    step(state, COAST);
    expect(state.pickups).toHaveLength(1);
    expect([p, q].filter((b) => b.respawn > 0)).toHaveLength(1);
  });

  it('come back after the respawn time, and only then give another item', () => {
    const { state, a, box } = onBox();
    step(state, COAST);
    a.item = null;
    a.charges = 0;
    step(state, COAST, Math.round(ITEMS.boxRespawn * TICK_RATE) - 5);
    expect(a.item).toBeNull(); // still broken
    step(state, COAST, 10);
    expect(a.item).not.toBeNull();
    expect(box.respawn).toBeGreaterThan(0);
  });

  it('are left alone by cars that have finished (their autopilot must not change the race)', () => {
    const { state, a, box } = onBox();
    a.finishTick = 0;
    step(state, COAST);
    expect(a.item).toBeNull();
    expect(box.respawn).toBe(0);
    expect(state.pickups).toEqual([]);
  });

  it('a finished car can no longer use the item it holds', () => {
    const { state, a, b } = onBox();
    state.itemBoxes = [];
    giveItem(a, 'oil');
    giveItem(b, 'oil');
    a.finishTick = 0;
    step(state, FIRE);
    expect(a.charges).toBe(ITEMS.charges.oil);
    expect(state.drops.map((d) => d.owner)).toEqual(['b']);
  });

  it('are left alone on the grid', () => {
    const { state, a, box } = onBox();
    state.phase = 'countdown';
    state.startTick = 1000;
    step(state, COAST);
    expect(a.item).toBeNull();
    expect(box.respawn).toBe(0);
  });

  it('hand out every kind, decided by the seed alone', () => {
    const got = (seed: number) => {
      const { state, a } = onBox(seed);
      step(state, COAST);
      return a.item;
    };
    const kinds = new Set(Array.from({ length: 20 }, (_, i) => got(i)));
    expect([...kinds].sort()).toEqual([...ITEMS.boxItems].sort());
    for (let seed = 0; seed < 5; seed++) expect(got(seed)).toBe(got(seed));
  });
});

describe('crossing the finish line', () => {
  it('ends every item effect the car has running (it is out of the race)', () => {
    const state = createGame(track, ['a'], { laps: 1, countdown: 0 });
    const car = state.cars[0]!;
    car.progress += track.centerline.length; // on the last stretch
    const own = ['bumpTime', 'boostTime', 'sparkTime', 'reverseTime', 'slowTime', 'oilTime', 'sandTime', 'trainTime'] as const;
    for (const key of own) car[key] = 10;
    for (let t = 0; t < 2 * TICK_RATE && car.finishTick === null; t++) step(state, { throttle: true, brake: false, steer: 0 });
    expect(car.finishTick).not.toBeNull();
    expect(Object.fromEntries(own.map((k) => [k, car[k]]))).toEqual(Object.fromEntries(own.map((k) => [k, 0])));
  });
});

describe('PRNG', () => {
  it('is repeatable from its state and stays in [0, 1)', () => {
    const a = { rng: 42 };
    const b = { rng: 42 };
    for (let i = 0; i < 1000; i++) {
      const x = nextRandom(a);
      expect(x).toBe(nextRandom(b));
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });
});
