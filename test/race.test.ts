import { describe, expect, it } from 'vitest';
import { AI_PROFILES, aiRaceInput } from '../src/ai/driver';
import { formatTime, ordinal, startBanner } from '../src/render/format';
import {
  RACE, TICK_RATE, countdownSeconds, createGame, lapTimes, position, raceTime, standings, stepGame,
} from '../src/sim/game';
import { forwardSpeed, type DriverInput, type GameState } from '../src/sim/types';
import { track1 } from './helpers';

const track = track1();
const GAS: DriverInput = { throttle: true, brake: false, steer: 0 };
const length = track.centerline.length;

function run(state: GameState, ticks: number, input: (id: string) => DriverInput): void {
  for (let t = 0; t < ticks; t++) stepGame(track, state, new Map(state.cars.map((c) => [c.id, input(c.id)])));
}

/**
 * Pretend a car on the grid has already driven all but the last few metres: it stays where
 * it is, just as far short of the finish as its grid spot is behind the line (60 px, 105 px, …).
 */
function onLastStretch(state: GameState, id: string): void {
  state.cars.find((c) => c.id === id)!.progress += state.laps * length;
}

describe('countdown', () => {
  it('counts 3-2-1, holds the cars, then starts the race', () => {
    const state = createGame(track, ['a', 'b']);
    expect(state.phase).toBe('countdown');
    expect(countdownSeconds(state)).toBe(3);
    const grid = state.cars.map((c) => ({ x: c.x, y: c.y }));

    const seen = new Set<number>();
    for (let t = 0; t < state.startTick; t++) {
      seen.add(countdownSeconds(state));
      run(state, 1, (id) => (id === 'a' ? GAS : { throttle: false, brake: false, steer: 0 }));
    }
    expect([...seen]).toEqual([3, 2, 1]);
    expect(state.cars.map((c) => ({ x: c.x, y: c.y }))).toEqual(grid);
    expect(state.phase).toBe('countdown');

    run(state, 1, () => GAS);
    expect(state.phase).toBe('racing');
  });

  it('holds a car that is still on the throttle at GO for the penalty time', () => {
    const state = createGame(track, ['early', 'fair']);
    run(state, state.startTick, (id) => (id === 'early' ? GAS : { throttle: false, brake: false, steer: 0 }));
    const [early, fair] = state.cars;

    run(state, Math.round(RACE.jumpStartPenalty * TICK_RATE) - 1, () => GAS);
    expect(forwardSpeed(early!)).toBe(0);
    expect(forwardSpeed(fair!)).toBeGreaterThan(100);

    run(state, 10, () => GAS);
    expect(forwardSpeed(early!)).toBeGreaterThan(0);
    expect(early!.penalty).toBe(0);
  });

  it('lets a car rev on the grid as long as it lets go before GO', () => {
    const state = createGame(track, ['revver']);
    run(state, state.startTick - 1, () => GAS);
    run(state, 1, () => ({ throttle: false, brake: false, steer: 0 }));

    run(state, 1, () => GAS);
    expect(state.phase).toBe('racing');
    expect(state.cars[0]!.penalty).toBe(0);
    run(state, 30, () => GAS);
    expect(forwardSpeed(state.cars[0]!)).toBeGreaterThan(0);
  });

  it('AI cars wait for GO and do not jump the start', () => {
    const state = createGame(track, ['a']);
    for (let t = 0; t < state.startTick + 60; t++) {
      stepGame(track, state, new Map([['a', aiRaceInput(track, state, state.cars[0]!, AI_PROFILES[0]!)]]));
    }
    expect(state.cars[0]!.penalty).toBe(0);
    expect(forwardSpeed(state.cars[0]!)).toBeGreaterThan(100);
  });

  it('gives a car without an input for the last countdown tick the benefit of the doubt', () => {
    const state = createGame(track, ['revver']);
    run(state, state.startTick - 1, () => GAS);
    stepGame(track, state, new Map()); // its input for the last tick before GO is missing

    run(state, 1, () => GAS);
    expect(state.cars[0]!.penalty).toBe(0);
  });

  it('clears the jump-start flag once the race is on', () => {
    const state = createGame(track, ['early']);
    run(state, state.startTick + 1, () => GAS);
    expect(state.cars[0]!.penalty).toBeGreaterThan(0);
    expect(state.cars[0]!.jumpStart).toBe(false);
  });
});

describe('finish', () => {
  it('records the finish tick after N laps and ends when everyone is home', () => {
    const state = createGame(track, ['a', 'b'], { laps: 2, countdown: 0 });
    onLastStretch(state, 'a'); // pole position: 60 px to go
    onLastStretch(state, 'b'); // 105 px to go
    const [a, b] = state.cars;

    run(state, 50, () => GAS);
    expect(a!.finishTick).not.toBeNull();
    expect(b!.finishTick).toBeNull();
    expect(state.phase).toBe('racing');

    run(state, 60, () => GAS);
    expect(b!.finishTick).toBeGreaterThan(a!.finishTick!);
    expect(state.phase).toBe('finished');
    expect(state.endTick).toBe(b!.finishTick);
    expect(standings(state).map((c) => c.id)).toEqual(['a', 'b']);
    expect(raceTime(state, a)).toBeCloseTo(a!.finishTick! / TICK_RATE);
  });

  it('does not finish before the last lap is complete', () => {
    const state = createGame(track, ['a'], { laps: 3, countdown: 0 });
    state.cars[0]!.progress = 2 * length - 200; // end of lap 2 of 3
    run(state, 90, () => GAS);
    expect(state.cars[0]!.progress).toBeGreaterThan(2 * length);
    expect(state.cars[0]!.finishTick).toBeNull();
  });

  it('calls the race when the time after the winner runs out', () => {
    const state = createGame(track, ['a', 'b'], { laps: 1, countdown: 0 });
    onLastStretch(state, 'a');
    run(state, 60, (id) => (id === 'a' ? GAS : { throttle: false, brake: false, steer: 0 }));
    const won = state.cars[0]!.finishTick!;
    expect(won).not.toBeNull();

    run(state, RACE.finishTimeout * TICK_RATE - (state.tick - won) - 1, () => ({ throttle: false, brake: false, steer: 0 }));
    expect(state.phase).toBe('racing');
    run(state, 1, () => ({ throttle: false, brake: false, steer: 0 }));
    expect(state.phase).toBe('finished');
    expect(state.cars[1]!.finishTick).toBeNull();
    expect(raceTime(state)).toBeCloseTo(state.endTick! / TICK_RATE);
  });
});

describe('lap times', () => {
  it('records the tick of each lap and times the laps from GO', () => {
    const state = createGame(track, ['a'], { laps: 3, countdown: 0 });
    const car = state.cars[0]!;
    car.progress = length - 80; // just short of completing lap 1
    run(state, 60, () => GAS);
    expect(car.lapTicks).toHaveLength(1);
    const first = car.lapTicks[0]!;
    expect(lapTimes(state, car)).toEqual([first / TICK_RATE]);

    car.progress = 2 * length - 80;
    run(state, 60, () => GAS);
    expect(car.lapTicks).toHaveLength(2);
    expect(lapTimes(state, car)[1]).toBeCloseTo((car.lapTicks[1]! - first) / TICK_RATE);
  });

  it('counts a lap only once when the car drives back over the line', () => {
    const state = createGame(track, ['a'], { laps: 3, countdown: 0 });
    const car = state.cars[0]!;
    car.progress = length - 80;
    run(state, 60, () => GAS);
    car.progress = length - 50; // as if it reversed back over the line
    run(state, 60, () => GAS);
    expect(car.lapTicks).toHaveLength(1);
  });

  it('records nothing on the grid', () => {
    const state = createGame(track, ['a'], { laps: 3 });
    state.cars[0]!.progress = length + 10;
    run(state, 10, () => GAS);
    expect(state.cars[0]!.lapTicks).toEqual([]);
  });
});

describe('standings', () => {
  function withCars(cars: { id: string; progress: number; finishTick: number | null }[]): GameState {
    const state = createGame(track, cars.map((c) => c.id));
    state.cars.forEach((car, i) => Object.assign(car, cars[i]));
    return state;
  }

  it('puts finished cars first by finish tick, then the rest by distance', () => {
    const state = withCars([
      { id: 'slow', progress: 100, finishTick: null },
      { id: 'second', progress: 5000, finishTick: 900 },
      { id: 'leader', progress: 300, finishTick: null },
      { id: 'winner', progress: 4800, finishTick: 850 },
    ]);
    expect(standings(state).map((c) => c.id)).toEqual(['winner', 'second', 'leader', 'slow']);
    expect(position(state, state.cars[2]!)).toBe(3);
  });

  it('breaks ties by grid order, so every peer gets the same result', () => {
    const state = withCars([
      { id: 'x', progress: 10, finishTick: 500 },
      { id: 'y', progress: 10, finishTick: 500 },
      { id: 'z', progress: -5, finishTick: null },
      { id: 'w', progress: -5, finishTick: null },
    ]);
    expect(standings(state).map((c) => c.id)).toEqual(['x', 'y', 'z', 'w']);
  });

  it('a car that is further along on the same finish tick wins', () => {
    const state = withCars([
      { id: 'behind', progress: 4000, finishTick: 500 },
      { id: 'ahead', progress: 4010, finishTick: 500 },
    ]);
    expect(standings(state).map((c) => c.id)).toEqual(['ahead', 'behind']);
  });

  it('does not change the order of state.cars', () => {
    const state = withCars([
      { id: 'a', progress: 0, finishTick: null },
      { id: 'b', progress: 50, finishTick: null },
    ]);
    standings(state);
    expect(state.cars.map((c) => c.id)).toEqual(['a', 'b']);
  });
});

describe('HUD formatting', () => {
  it('formats race times', () => {
    expect(formatTime(0)).toBe('0:00.00');
    expect(formatTime(83.456)).toBe('1:23.45');
    expect(formatTime(59.999)).toBe('0:59.99');
    expect(formatTime(600.1)).toBe('10:00.10');
  });

  it('writes ordinals', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101].map(ordinal)).toEqual(
      ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st'],
    );
  });

  it('shows 3, 2, 1, GO! and then nothing', () => {
    expect(startBanner(3, 0)).toBe('3');
    expect(startBanner(1, 0)).toBe('1');
    expect(startBanner(0, 0)).toBe('GO!');
    expect(startBanner(0, 0.99)).toBe('GO!');
    expect(startBanner(0, 1)).toBeNull();
  });

});
