import { describe, expect, it } from 'vitest';
import { CAR } from '../src/sim/car';
import { BUMP } from '../src/sim/collisions';
import { createGame, stepGame } from '../src/sim/game';
import { forwardSpeed, type CarState, type DriverInput } from '../src/sim/types';
import { track1 } from './helpers';

const track = track1();
const FULL: DriverInput = { throttle: true, brake: false, steer: 0 };

function run(ticks: number, cars: CarState[], input: (car: CarState) => DriverInput, after?: () => void): void {
  const state = { tick: 0, cars };
  for (let t = 0; t < ticks; t++) {
    stepGame(track, state, new Map(cars.map((c) => [c.id, input(c)])));
    after?.();
  }
}

/** A car placed on the bottom straight (the start straight runs east along y = start.y). */
function carAt(id: string, x: number, dy: number, angle: number, speed: number): CarState {
  const car = createGame(track, [id]).cars[0]!;
  Object.assign(car, { x, y: track.start.y + dy, angle, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed });
  return car;
}

describe('driving', () => {
  it('accelerates to max speed and no further', () => {
    const car = carAt('a', 1000, 0, 0, 0);
    run(60 * 4, [car], () => FULL);
    expect(forwardSpeed(car)).toBeCloseTo(CAR.maxSpeed, 0);
  });

  it('turns no faster than the turn rate, regardless of speed', () => {
    const car = carAt('a', 1000, 0, 0, CAR.maxSpeed);
    const before = car.angle;
    run(30, [car], () => ({ throttle: true, brake: false, steer: 1 }));
    expect(car.angle - before).toBeLessThanOrEqual(CAR.turnRate * 0.5 + 1e-9);
  });

  it('is deterministic: same inputs give identical state', () => {
    const play = (): CarState[] => {
      const state = createGame(track, ['a', 'b', 'c']);
      for (let t = 0; t < 600; t++) {
        const steer = Math.sin(t / 40);
        stepGame(track, state, new Map(state.cars.map((c, i) => [c.id, { throttle: t % 90 < 70, brake: false, steer: i === 1 ? -steer : steer }])));
      }
      return state.cars;
    };
    expect(play()).toEqual(play());
  });
});

describe('kerb walls', () => {
  it.each([0.3, 0.8, 1.2, Math.PI / 2])('keep a car on the road when driven flat out into them (angle %f)', (offset) => {
    // Aim at the outer (south) kerb of the start straight
    const car = carAt('a', 2000, 0, Math.PI / 2 - offset, CAR.maxSpeed);
    run(120, [car], () => FULL, () => expect(car.onRoad).toBe(true));
  });

  it('bounce a car away with at least the minimum bump speed', () => {
    const car = carAt('a', 2000, 60, Math.PI / 2, 300); // heading straight at the south kerb
    let bounced = 0;
    run(60, [car], () => ({ throttle: false, brake: false, steer: 0 }), () => {
      bounced = Math.min(bounced, car.vy); // negative vy = moving away from the south wall
    });
    expect(-bounced).toBeGreaterThanOrEqual(BUMP.wallMinBounce * 0.8); // minus a little coasting drag
  });
});

describe('car bumps', () => {
  it('bounce head-on cars apart', () => {
    const a = carAt('a', 2000, 0, 0, 300);
    const b = carAt('b', 2100, 4, Math.PI, 300);
    run(30, [a, b], () => ({ throttle: false, brake: false, steer: 0 }));
    expect(a.vx).toBeLessThan(0);
    expect(b.vx).toBeGreaterThan(0);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(48);
  });

  it('bounce even a gentle touch apart with the minimum bounce', () => {
    const a = carAt('a', 2000, 0, 0, 0);
    const b = carAt('b', 2040, 0, Math.PI, 20); // creeping into a
    let separating = 0;
    run(5, [a, b], () => ({ throttle: false, brake: false, steer: 0 }), () => {
      separating = Math.max(separating, b.vx - a.vx);
    });
    expect(separating).toBeGreaterThan(BUMP.minBounce * 0.9); // minus one tick of coasting drag
  });

  it('spin a car that is hit off-centre from the side', () => {
    const target = carAt('a', 2000, 0, 0, 0);
    const hitter = carAt('b', 2012, -40, Math.PI / 2, 350); // into a's front half from the north
    let maxSpin = 0;
    run(20, [target, hitter], () => ({ throttle: false, brake: false, steer: 0 }), () => {
      maxSpin = Math.max(maxSpin, Math.abs(target.spin));
    });
    expect(maxSpin).toBeGreaterThan(0.5);
  });

  it('never leaves cars overlapping on the grid', () => {
    const state = createGame(track, ['a', 'b', 'c', 'd', 'e', 'f']);
    stepGame(track, state, new Map());
    for (const c of state.cars) expect(c.vx ** 2 + c.vy ** 2).toBeLessThan(1); // no bumps at start
  });
});
