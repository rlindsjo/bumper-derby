import { describe, expect, it } from 'vitest';
import { CAR, stepCar } from '../src/sim/car';
import { BUMP } from '../src/sim/collisions';
import { createGame, stepGame, TICK_RATE } from '../src/sim/game';
import { ITEMS, giveItem, inBumpMode, isBoosting } from '../src/sim/items';
import { forwardSpeed, type BumpEvent, type CarState, type DriverInput, type GameState } from '../src/sim/types';
import { track1 } from './helpers';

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

describe('bump mode charges', () => {
  it('every car starts holding bump mode with full charges, not yet running', () => {
    const state = createGame(track, ['a', 'b']);
    for (const car of state.cars) {
      expect(car.item).toBe('bump');
      expect(car.charges).toBe(ITEMS.charges.bump);
      expect(inBumpMode(car)).toBe(false);
    }
  });

  it('a press fires one charge for the bump duration; holding the button fires no more', () => {
    const state = createGame(track, ['a'], { countdown: 0 });
    const car = state.cars[0]!;
    step(state, FIRE);
    expect(car.charges).toBe(ITEMS.charges.bump - 1);
    expect(inBumpMode(car)).toBe(true);
    step(state, FIRE, Math.round(ITEMS.bumpDuration * TICK_RATE) + 30); // held past the end
    expect(inBumpMode(car)).toBe(false);
    expect(car.charges).toBe(ITEMS.charges.bump - 1);
  });

  it('a press while bump mode is running is ignored, and charges run out', () => {
    const state = createGame(track, ['a'], { countdown: 0 });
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
    const state = createGame(track, ['a'], { countdown: 1 });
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
  it('does not stack: a car holding an item ignores another one', () => {
    const car = createGame(track, ['a']).cars[0]!;
    car.charges = 1;
    expect(giveItem(car, 'bump')).toBe(false);
    expect(car.charges).toBe(1);
  });

  it('a free slot takes an item with full charges', () => {
    const car = createGame(track, ['a']).cars[0]!;
    car.item = null;
    car.charges = 0;
    expect(giveItem(car, 'bump')).toBe(true);
    expect(car).toMatchObject({ item: 'bump', charges: ITEMS.charges.bump });
  });

  it('pressing with nothing held does nothing', () => {
    const state = createGame(track, ['a'], { countdown: 0 });
    const car = state.cars[0]!;
    car.item = null;
    car.charges = 0;
    step(state, FIRE);
    expect(inBumpMode(car)).toBe(false);
  });
});

describe('bump mode hits', () => {
  /** b T-bones a stationary a at 100 px/s (a medium hit), optionally in bump mode. Returns how a was knocked about. */
  function tBone(powered: boolean): { target: CarState; hitter: CarState; skid: number; spin: number; events: BumpEvent[] } {
    const target = carAt('a', 2000, 0, 0, 0);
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

  it('do not skid a car that is only nudged', () => {
    const a = carAt('a', 2000, 0, 0, 0);
    const b = carAt('b', 2040, 0, Math.PI, 20); // creeping into a
    b.bumpTime = ITEMS.bumpDuration;
    const state = { ...createGame(track, [], { countdown: 0 }), cars: [a, b] };
    step(state, COAST, 10);
    expect(a.skid).toBe(0);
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
