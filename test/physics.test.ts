import { describe, expect, it } from 'vitest';
import { CAR, gripFactor, stepCar, wrongWayAssist } from '../src/sim/car';
import { BUMP } from '../src/sim/collisions';
import { createGame, stepGame } from '../src/sim/game';
import { forwardSpeed, type BumpEvent, type CarState, type DriverInput } from '../src/sim/types';
import { track1 } from './helpers';

const track = track1();
const FULL: DriverInput = { throttle: true, brake: false, steer: 0 };

function run(ticks: number, cars: CarState[], input: (car: CarState) => DriverInput, after?: () => void): void {
  const state = { ...createGame(track, [], { countdown: 0 }), cars };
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

  describe('standing still (e.g. wedged against a wall, which cancels the speed each tick)', () => {
    /** Turn after 1 s with the car held in place. */
    const turnWhenStuck = (input: DriverInput): number => {
      const car = carAt('a', 1000, 0, 0, 0);
      run(60, [car], () => input, () => Object.assign(car, { x: 1000, y: track.start.y, vx: 0, vy: 0 }));
      return car.angle;
    };

    it('turns with throttle, like driving forward', () => {
      expect(turnWhenStuck({ throttle: true, brake: false, steer: 1 })).toBeGreaterThan(0.6);
    });

    it('turns the other way with brake / reverse, like reversing', () => {
      expect(turnWhenStuck({ throttle: false, brake: true, steer: 1 })).toBeLessThan(-0.6);
    });

    it('does not spin on the spot without a pedal', () => {
      expect(turnWhenStuck({ throttle: false, brake: false, steer: 1 })).toBeCloseTo(0, 5);
    });
  });

  describe('wrong-way assist', () => {
    /** Angle turned in 0.2 s at speed, starting `offset` rad off a race direction of 0. */
    const turned = (offset: number, steer: number): number => {
      const car = carAt('a', 1000, 0, offset, 300);
      car.steering = steer;
      for (let t = 0; t < 12; t++) stepCar(car, { throttle: true, brake: false, steer }, 1 / 60, true, 0);
      return car.angle - offset;
    };

    it('leaves steering alone when roughly facing the right way', () => {
      expect(turned(0.5, 1)).toBeCloseTo(-turned(0.5, -1), 9);
      expect(wrongWayAssist(1, 2)).toBe(1);
    });

    it('makes turning back easier than turning further away when facing the wrong way', () => {
      // 2.2 rad clockwise of the race direction: steering left (-1) turns back
      const back = -turned(2.2, -1);
      const away = turned(2.2, 1);
      expect(back).toBeGreaterThan(away * 1.5);
    });

    it('is strongest when facing straight back', () => {
      expect(wrongWayAssist(-3, -1)).toBeCloseTo(1 + CAR.assistToward);
      expect(wrongWayAssist(-3, 1)).toBeCloseTo(1 - CAR.assistAway);
    });
  });

  it('is deterministic: same inputs give identical state', () => {
    const play = (): CarState[] => {
      const state = createGame(track, ['a', 'b', 'c'], { countdown: 0 });
      for (let t = 0; t < 600; t++) {
        const steer = Math.sin(t / 40);
        stepGame(track, state, new Map(state.cars.map((c, i) => [c.id, { throttle: t % 90 < 70, brake: false, steer: i === 1 ? -steer : steer }])));
      }
      return state.cars;
    };
    expect(play()).toEqual(play());
  });
});

describe('braking flag', () => {
  const BRAKE: DriverInput = { throttle: false, brake: true, steer: 0 };

  it('is set while braking a forward-rolling car, and cleared when it stops or the brake is let go', () => {
    const car = carAt('a', 1000, 0, 0, CAR.maxSpeed);
    stepCar(car, BRAKE, 1 / 60, true, 0);
    expect(car.braking).toBe(true);
    stepCar(car, FULL, 1 / 60, true, 0);
    expect(car.braking).toBe(false);
  });

  it('is not set while reversing on the brake', () => {
    const car = carAt('a', 1000, 0, 0, 0);
    for (let t = 0; t < 60; t++) stepCar(car, BRAKE, 1 / 60, true, 0);
    expect(forwardSpeed(car)).toBeLessThan(0);
    expect(car.braking).toBe(false);
  });

  it('is not set for a car held on the grid or during a jump-start penalty', () => {
    const car = carAt('a', 1000, 0, 0, 200);
    const state = { ...createGame(track, []), cars: [car] }; // still counting down
    stepGame(track, state, new Map([[car.id, BRAKE]]));
    expect(car.braking).toBe(false);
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

describe('skid after a bump', () => {
  const COAST: DriverInput = { throttle: false, brake: false, steer: 0 };
  /** Sideways (right-hand) speed relative to the car's heading. */
  const sideSpeed = (c: CarState): number => -c.vx * Math.sin(c.angle) + c.vy * Math.cos(c.angle);

  /** T-bone: b drives into the side of a stationary a. Returns how long a slides sideways. */
  function tBone(speed: number): { target: CarState; skid: number; slideTime: number } {
    const target = carAt('a', 2000, 0, 0, 0);
    const hitter = carAt('b', 2000, -40, Math.PI / 2, speed);
    let skid = 0;
    let slideTicks = 0;
    run(120, [target, hitter], () => COAST, () => {
      skid = Math.max(skid, target.skid);
      if (Math.abs(sideSpeed(target)) > 40) slideTicks++;
    });
    return { target, skid, slideTime: slideTicks / 60 };
  }

  it('a hard hit makes the car skid for about 0.5–1 s', () => {
    const { skid } = tBone(350);
    expect(skid).toBeGreaterThanOrEqual(0.5);
    expect(skid).toBeLessThanOrEqual(BUMP.maxSkid);
  });

  it('a skidding car keeps sliding sideways much longer than with full grip', () => {
    const { slideTime } = tBone(350);
    // With full grip the ~330 px/s shove would be gone in ~0.25 s
    expect(slideTime).toBeGreaterThan(0.5);
  });

  it('a hard hit knocks the car off its line and twists it', () => {
    const target = carAt('a', 2000, 0, 0, 0);
    const hitter = carAt('b', 2000, -40, Math.PI / 2, 350);
    let twist = 0;
    run(120, [target, hitter], () => COAST, () => { twist = Math.max(twist, Math.abs(target.angle)); });
    expect(Math.abs(target.y - track.start.y)).toBeGreaterThan(50);
    expect(twist).toBeGreaterThan(0.3); // ~17°+
  });

  it('a knocked car swings back to roughly the race direction', () => {
    // Bump mode hits twist hardest; the victim must still end up facing forward
    const target = carAt('a', 2000, 0, 0, 300);
    const hitter = carAt('b', 2030, -40, Math.PI / 2, 350);
    hitter.bumpTime = 3;
    let twist = 0;
    run(60, [target, hitter], () => FULL, () => { twist = Math.max(twist, Math.abs(target.angle)); });
    expect(twist).toBeGreaterThan(0.6); // a proper spin-out (~35°+)...
    expect(Math.abs(target.angle)).toBeLessThan(0.15); // ...but back within ~9° after 1 s
  });

  it('a hard hit costs forward speed', () => {
    const target = carAt('a', 2000, 0, 0, 300);
    const hitter = carAt('b', 2030, -40, Math.PI / 2, 350);
    let slowest = Infinity;
    run(20, [target, hitter], () => FULL, () => { slowest = Math.min(slowest, forwardSpeed(target)); });
    expect(slowest).toBeLessThan(300 * (1 - BUMP.crashSpeedLoss / 2));
  });

  it('a rear-end makes the car in front wiggle, the hitter much less', () => {
    const front = carAt('a', 2000, 0, 0, 300);
    const hitter = carAt('b', 1952, 6, 0, 400);
    let frontSkid = 0;
    let hitterSkid = 0;
    let twist = 0;
    run(60, [front, hitter], () => FULL, () => {
      frontSkid = Math.max(frontSkid, front.skid);
      hitterSkid = Math.max(hitterSkid, hitter.skid);
      twist = Math.max(twist, Math.abs(front.angle));
    });
    expect(frontSkid).toBeGreaterThan(0.2);
    expect(hitterSkid).toBeLessThan(frontSkid / 2);
    expect(twist).toBeGreaterThan(0.02); // a small wiggle...
    expect(twist).toBeLessThan(0.35); // ...but not thrown sideways
  });

  it('kerb hits slow the car down but do not skid or twist it much', () => {
    const car = carAt('a', 2000, 60, 0.8, CAR.maxSpeed); // into the south kerb
    let twist = 0;
    run(60, [car], () => FULL, () => {
      expect(car.skid).toBe(0);
      twist = Math.max(twist, Math.abs(car.angle - 0.8));
    });
    expect(twist).toBeLessThan(0.15);
  });

  it('a gentle touch does not cause a skid', () => {
    const a = carAt('a', 2000, 0, 0, 0);
    const b = carAt('b', 2040, 0, Math.PI, 20);
    run(10, [a, b], () => COAST);
    expect(a.skid).toBe(0);
    expect(b.skid).toBe(0);
  });

  it('wears off and restores full grip', () => {
    const { target } = tBone(350);
    expect(target.skid).toBe(0); // 2 s later
    expect(gripFactor(target)).toBe(1);
  });

  it('self-righting only acts while skidding, so it never steers a normal car', () => {
    const car = carAt('a', 1000, 0, 1, 300);
    stepCar(car, { throttle: true, brake: false, steer: 0 }, 1 / 60, true, 0);
    expect(car.angle).toBe(1);
    car.skid = 1;
    for (let t = 0; t < 60; t++) stepCar(car, { throttle: true, brake: false, steer: 0 }, 1 / 60, true, 0);
    expect(Math.abs(car.angle)).toBeLessThan(0.1);
  });

  it('self-righting turns the short way round, across ±π', () => {
    const car = carAt('a', 1000, 0, Math.PI - 0.3, 0);
    car.skid = 1;
    for (let t = 0; t < 60; t++) stepCar(car, { throttle: false, brake: false, steer: 0 }, 1 / 60, true, -Math.PI + 0.3);
    expect(car.angle).toBeGreaterThan(Math.PI); // turned up through π, not the long way down
    expect(Math.cos(car.angle - (Math.PI + 0.3))).toBeGreaterThan(Math.cos(0.1));
  });

  it('caps the speed the engine can reach while skidding', () => {
    const car = carAt('a', 1000, 0, 0, 0);
    run(60 * 3, [car], () => FULL, () => { car.skid = 1; });
    expect(forwardSpeed(car)).toBeLessThanOrEqual(CAR.skidMaxSpeed + 1e-9);
    expect(forwardSpeed(car)).toBeGreaterThan(CAR.skidMaxSpeed - 1);
  });
});

describe('bump events', () => {
  const COAST: DriverInput = { throttle: false, brake: false, steer: 0 };

  /** Runs the cars and returns every bump event, tagged with the tick it happened in. */
  function bumps(ticks: number, cars: CarState[], input: DriverInput = COAST): (BumpEvent & { tick: number })[] {
    const state = { ...createGame(track, [], { countdown: 0 }), cars };
    const all: (BumpEvent & { tick: number })[] = [];
    for (let t = 0; t < ticks; t++) {
      stepGame(track, state, new Map(cars.map((c) => [c.id, input])));
      all.push(...state.bumps.map((b) => ({ ...b, tick: state.tick })));
    }
    return all;
  }

  it('reports a car hit once, between the cars, with the closing speed', () => {
    const a = carAt('a', 2000, 0, 0, 300);
    const b = carAt('b', 2100, 0, Math.PI, 300);
    const events = bumps(30, [a, b]);
    expect(events).toHaveLength(1);
    const [e] = events;
    expect(e).toMatchObject({ kind: 'car', cars: ['a', 'b'] });
    expect(e!.strength).toBeGreaterThan(500); // ~600 px/s head-on, minus a little coasting
    expect(e!.strength).toBeLessThanOrEqual(600);
    expect(e!.x).toBeGreaterThan(2040);
    expect(e!.x).toBeLessThan(2060);
    expect(e!.nx).toBeCloseTo(1); // from a towards b
  });

  it('reports a kerb hit with the normal pointing back into the road', () => {
    const car = carAt('a', 2000, 60, Math.PI / 2, 300); // straight at the south kerb
    const events = bumps(60, [car]);
    expect(events.length).toBeGreaterThanOrEqual(1);
    const hit = events.reduce((m, e) => (e.strength > m.strength ? e : m));
    expect(hit).toMatchObject({ kind: 'wall', cars: ['a'] });
    expect(hit.strength).toBeGreaterThan(250);
    expect(hit.ny).toBeLessThan(-0.9); // north, away from the south kerb
    expect(hit.y).toBeGreaterThan(car.y); // contact is on the kerb side of the car
  });

  it('does not report gentle pushing or driving on an open road', () => {
    const a = carAt('a', 2000, 0, 0, 0);
    const b = carAt('b', 2040, 0, Math.PI, 15);
    expect(bumps(10, [a, b])).toHaveLength(0);
    expect(bumps(120, [carAt('c', 1000, 0, 0, 0)], FULL)).toHaveLength(0);
  });

  it('only keeps the events of the last tick', () => {
    const a = carAt('a', 2000, 0, 0, 300);
    const b = carAt('b', 2100, 0, Math.PI, 300);
    const state = { ...createGame(track, [], { countdown: 0 }), cars: [a, b] };
    let seen = false;
    for (let t = 0; t < 30; t++) {
      stepGame(track, state, new Map());
      if (state.bumps.length > 0) seen = true;
      else if (seen) return; // cleared again after the hit
    }
    throw new Error('the bump was never reported, or never cleared');
  });
});
