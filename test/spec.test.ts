import { describe, expect, it } from 'vitest';
import { CAR, acceleration, baseGrip, stepCar, topSpeed } from '../src/sim/car';
import { collideCars, massSkid } from '../src/sim/collisions';
import { createGame } from '../src/sim/game';
import { CAR_CLASSES, STOCK_SPEC, carClass, type CarSpec } from '../src/sim/spec';
import { forwardSpeed, type CarState, type DriverInput } from '../src/sim/types';
import { track1 } from './helpers';

const track = track1();
const DT = 1 / 60;
const FULL: DriverInput = { throttle: true, brake: false, steer: 0 };
const spec = (id: string): CarSpec => carClass(id).spec;

/** A car standing still at the origin facing +x, with `s` as its build. */
function carWith(s: CarSpec, over: Partial<CarState> = {}): CarState {
  const car = createGame(track, ['a'], { specs: { a: s } }).cars[0]!;
  return Object.assign(car, { x: 0, y: 0, angle: 0, vx: 0, vy: 0 }, over);
}

/** Seconds of full throttle on an open road until the car reaches `speed`. */
function timeTo(s: CarSpec, speed: number): number {
  const car = carWith(s);
  for (let t = 1; t < 60 * 10; t++) {
    stepCar(car, FULL, DT, true);
    if (forwardSpeed(car) >= speed) return t * DT;
  }
  return Infinity;
}

/** Sideways (right-hand) speed relative to the car's heading. */
const sideSpeed = (c: CarState): number => -c.vx * Math.sin(c.angle) + c.vy * Math.cos(c.angle);

/** Largest sideways slide during `seconds` at full lock and full throttle from the car's top speed. */
function drift(s: CarSpec, seconds = 0.6): number {
  const car = carWith(s);
  car.vx = topSpeed(car);
  let most = 0;
  for (let t = 0; t < seconds * 60; t++) {
    stepCar(car, { throttle: true, brake: false, steer: 1 }, DT, true);
    most = Math.max(most, Math.abs(sideSpeed(car)));
  }
  return most;
}

describe('car spec', () => {
  it('is the stock all-rounder unless the race says otherwise, and each car gets its own copy', () => {
    const shared = { ...spec('heavy') };
    const state = createGame(track, ['a', 'b', 'c'], { specs: { a: shared, b: shared } });
    expect(state.cars[2]!.spec).toEqual(STOCK_SPEC);
    expect(state.cars[0]!.spec).toEqual(shared);
    expect(state.cars[0]!.spec).not.toBe(state.cars[1]!.spec);
  });

  it('an unknown class id is the all-rounder', () => {
    expect(carClass('rocket').id).toBe('allround');
    expect(carClass(undefined).spec).toEqual(STOCK_SPEC);
  });

  it('the stock car keeps the CAR tuning', () => {
    const car = carWith(STOCK_SPEC);
    expect(topSpeed(car)).toBe(CAR.maxSpeed);
    expect(acceleration(car)).toBe(CAR.acceleration);
    expect(baseGrip(car)).toBe(CAR.grip);
  });

  it('a heavy car is slower off the line but reaches the same top speed', () => {
    expect(timeTo(spec('heavy'), 300)).toBeGreaterThan(timeTo(STOCK_SPEC, 300) * 1.15);
    expect(timeTo(spec('heavy'), CAR.maxSpeed - 1)).toBeLessThan(Infinity);
    expect(topSpeed(carWith(spec('heavy')))).toBe(CAR.maxSpeed);
  });

  it('a speedster has the highest top speed, a nimble car the quickest start', () => {
    const tops = CAR_CLASSES.map((c) => topSpeed(carWith(c.spec)));
    expect(Math.max(...tops)).toBe(topSpeed(carWith(spec('speedster'))));
    expect(timeTo(spec('speedster'), CAR.maxSpeed * 1.05)).toBeLessThan(Infinity);
    const starts = CAR_CLASSES.map((c) => timeTo(c.spec, 250));
    expect(Math.min(...starts)).toBe(timeTo(spec('nimble'), 250));
  });

  it('a heavy car slides wide in a fast bend where the all-rounder holds its line', () => {
    expect(drift(STOCK_SPEC)).toBeLessThan(25); // one tick's turn, taken out again at once
    expect(drift(spec('heavy'))).toBeGreaterThan(60);
  });

  it('no class is best at everything', () => {
    const stats = CAR_CLASSES.map((c) => {
      const car = carWith(c.spec);
      return [topSpeed(car), acceleration(car), baseGrip(car), c.spec.steering, c.spec.mass];
    });
    for (const [i, a] of stats.entries()) {
      for (const [j, b] of stats.entries()) {
        if (i === j) continue;
        const dominates = a.every((v, k) => v >= b[k]!) && a.some((v, k) => v > b[k]!);
        expect(dominates, `${CAR_CLASSES[i]!.id} beats ${CAR_CLASSES[j]!.id} everywhere`).toBe(false);
      }
    }
  });
});

describe('weight in car bumps', () => {
  /** a drives at `speed` into b standing still, nose to tail, until they part. */
  function rearEnd(sa: CarSpec, sb: CarSpec, speed = 300): { a: CarState; b: CarState } {
    const a = carWith(sa, { x: 0, vx: speed });
    const b = carWith(sb, { x: 46 });
    b.id = 'b';
    for (let t = 0; t < 10; t++) {
      for (const c of [a, b]) {
        c.x += c.vx * DT;
        c.y += c.vy * DT;
      }
      collideCars([a, b]);
    }
    return { a, b };
  }

  it('keeps the momentum, the lighter car changing speed more', () => {
    // Too soft a touch to skid, which would cost forward speed
    const heavy = spec('heavy');
    const { a, b } = rearEnd(heavy, STOCK_SPEC, 25);
    expect(a.vx * heavy.mass + b.vx).toBeCloseTo(25 * heavy.mass, 6);
    expect(b.vx).toBeGreaterThan(25 - a.vx);
  });

  it('a heavy car shoves a stock car harder than a stock car does', () => {
    expect(rearEnd(spec('heavy'), STOCK_SPEC).b.vx).toBeGreaterThan(rearEnd(STOCK_SPEC, STOCK_SPEC).b.vx * 1.1);
  });

  it('a heavy car is knocked about less, and knocks a light one about more', () => {
    // Slow enough that the skid stays under BUMP.maxSkid
    const stock = rearEnd(STOCK_SPEC, STOCK_SPEC, 150).b.skid;
    expect(stock).toBeGreaterThan(0.3);
    expect(rearEnd(STOCK_SPEC, spec('heavy'), 150).b.skid).toBeLessThan(stock * 0.8);
    expect(rearEnd(spec('heavy'), spec('nimble'), 150).b.skid).toBeGreaterThan(stock * 1.2);
  });

  it('weight does not change a hit between equals', () => {
    const light = carWith(spec('nimble'));
    expect(massSkid(light, carWith(spec('nimble')))).toBe(1);
    expect(massSkid(carWith(STOCK_SPEC), carWith(STOCK_SPEC))).toBe(1);
  });
});
