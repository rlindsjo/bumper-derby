import { describe, expect, it } from 'vitest';
import { aiRaceInput, aiWantsTrain, AI_PROFILES } from '../src/ai/driver';
import { CAR } from '../src/sim/car';
import { createGame, stepGame, TICK_RATE } from '../src/sim/game';
import { ITEMS, boxItem, giveItem, isTrain, trainWeight } from '../src/sim/items';
import { isOnRoad, parseTrack } from '../src/sim/track';
import { TRACKS } from '../src/tracks/tracks';
import type { BumpEvent, CarState, DriverInput, GameState } from '../src/sim/types';
import { realSurfaceMasks, track1 } from './helpers';

const track = track1();
const COAST: DriverInput = { throttle: false, brake: false, steer: 0 };
const FIRE: DriverInput = { ...COAST, useItem: true };
const TRAIN_TICKS = Math.round(ITEMS.trainDuration * TICK_RATE);

function race(ids: string[], options: Parameters<typeof createGame>[2] = {}): GameState {
  const state = createGame(track, ids, { countdown: 0, ...options });
  state.phase = 'racing';
  return state;
}

function step(state: GameState, input: (c: CarState) => DriverInput, ticks = 1, t = track): void {
  for (let i = 0; i < ticks; i++) stepGame(t, state, new Map(state.cars.map((c) => [c.id, input(c)])));
}

/** Cars spread out along the track, the first one furthest ahead. */
function field(n: number, options: Parameters<typeof createGame>[2] = {}): GameState {
  const ids = Array.from({ length: n }, (_, i) => `c${i}`);
  const state = race(ids, options);
  state.cars.forEach((c, i) => (c.progress = (n - i) * 100));
  return state;
}

describe('express train odds', () => {
  it('are zero for the leader and grow towards the back', () => {
    const state = field(8);
    const weights = state.cars.map((c) => trainWeight(state, c));
    expect(weights[0]).toBe(0);
    for (let i = 1; i < weights.length; i++) expect(weights[i]).toBeGreaterThan(weights[i - 1]!);
    expect(weights[7]).toBeCloseTo(ITEMS.trainOdds);
  });

  it('are zero alone on the track', () => {
    const state = race(['a']);
    expect(trainWeight(state, state.cars[0]!)).toBe(0);
  });

  it('are much lower for the AI', () => {
    const state = field(4, { aiCars: ['c3'] });
    const human = field(4);
    expect(state.cars[3]!.ai).toBe(true);
    expect(state.cars[2]!.ai).toBe(false);
    expect(trainWeight(state, state.cars[3]!)).toBeCloseTo(trainWeight(human, human.cars[3]!) * ITEMS.trainAiOdds);
  });

  it('give the last car a train about trainOdds / (box items + trainOdds) of the time, the leader never', () => {
    const state = field(8);
    const draws = 4000;
    let last = 0;
    let first = 0;
    for (let i = 0; i < draws; i++) {
      if (boxItem(state, state.cars[7]!) === 'train') last++;
      if (boxItem(state, state.cars[0]!) === 'train') first++;
    }
    expect(first).toBe(0);
    const expected = ITEMS.trainOdds / (ITEMS.boxItems.length + ITEMS.trainOdds);
    expect(last / draws).toBeGreaterThan(expected - 0.03);
    expect(last / draws).toBeLessThan(expected + 0.03);
  });

  it('come from the seed alone', () => {
    const draw = () => {
      const state = field(8, { seed: 7 });
      return Array.from({ length: 50 }, () => boxItem(state, state.cars[6]!));
    };
    expect(draw()).toEqual(draw());
    expect(draw()).toContain('train');
  });
});

describe('express train', () => {
  /** One car on the start straight holding a train. */
  function boarded(): { state: GameState; car: CarState } {
    const state = race(['a']);
    const car = state.cars[0]!;
    giveItem(car, 'train');
    return { state, car };
  }

  it('is one charge that runs for trainDuration', () => {
    const { state, car } = boarded();
    expect(car.charges).toBe(1);
    step(state, () => FIRE);
    expect(isTrain(car)).toBe(true);
    expect(car.item).toBeNull();
    step(state, () => COAST, TRAIN_TICKS - 2);
    expect(isTrain(car)).toBe(true);
    step(state, () => COAST, 3);
    expect(isTrain(car)).toBe(false);
  });

  it('gets to trainSpeed without the throttle and ends at about normal top speed', () => {
    const { state, car } = boarded();
    step(state, () => FIRE);
    let top = 0;
    for (let i = 0; i < TRAIN_TICKS - 1; i++) {
      step(state, () => ({ ...COAST, brake: true })); // pedals do nothing
      top = Math.max(top, Math.hypot(car.vx, car.vy));
    }
    expect(top).toBeGreaterThan(ITEMS.trainSpeed * 0.97);
    expect(top).toBeLessThan(ITEMS.trainSpeed * 1.1);
    expect(Math.hypot(car.vx, car.vy)).toBeLessThan(CAR.maxSpeed * 1.1);
  });

  it.each(TRACKS.map((t) => [t.name, t] as const))('stays on the road and keeps its speed all round %s, whatever the steering', (_name, def) => {
    const t = parseTrack(def.map, realSurfaceMasks());
    for (const steer of [-1, 0, 1]) {
      const state = createGame(t, ['a'], { countdown: 0 });
      state.phase = 'racing';
      state.itemBoxes = []; // a box would swap the train for another item
      const car = state.cars[0]!;
      // Re-board whenever it runs out, so the train covers a whole lap
      let distance = 0;
      const start = car.progress;
      for (let i = 0; car.progress - start < t.centerline.length; i++) {
        expect(i, 'never stalls').toBeLessThan((t.centerline.length / (CAR.maxSpeed * 0.75)) * TICK_RATE);
        if (!isTrain(car) && car.item === null) giveItem(car, 'train');
        const before = car.progress;
        step(state, () => ({ ...COAST, steer, useItem: i % 2 === 0 }), 1, t);
        if (isTrain(car)) {
          expect(isOnRoad(t, car.x, car.y), `tick ${i}`).toBe(true);
          expect(Math.hypot(car.vx, car.vy), `tick ${i}`).toBeLessThan(ITEMS.trainSpeed * 1.25);
          expect(car.progress, `tick ${i}`).toBeGreaterThan(before - 2); // never runs backwards
          expect(state.bumps.filter((b) => b.kind === 'wall'), `tick ${i}`).toEqual([]);
          distance += car.progress - before;
        }
      }
      expect(distance).toBeGreaterThan(t.centerline.length * 0.9);
    }
  });

  it('pulls a car facing the wrong way on the edge of the road onto its rails', () => {
    const { state, car } = boarded();
    car.angle += Math.PI;
    car.y += 110;
    car.s = track.centerline.project(car.x, car.y).s;
    step(state, () => FIRE);
    step(state, () => COAST, TICK_RATE);
    expect(Math.cos(car.angle - track.start.angle)).toBeGreaterThan(0.95);
    expect(Math.abs(car.y - track.start.y)).toBeLessThanOrEqual(ITEMS.trainLane + 1);
  });

  it.each(['boost', 'bump'] as const)('keeps %s charges for after the ride (they would do nothing on the rails)', (kind) => {
    const { state, car } = boarded();
    state.itemBoxes = []; // another box on the way would swap the item
    step(state, () => FIRE);
    step(state, () => COAST);
    giveItem(car, kind); // from a box on the way
    step(state, () => FIRE);
    step(state, () => COAST);
    expect(car).toMatchObject({ item: kind, charges: ITEMS.charges[kind], boostTime: 0, bumpTime: 0 });
    step(state, () => COAST, TRAIN_TICKS);
    expect(isTrain(car)).toBe(false);
    step(state, () => FIRE);
    expect(car.charges).toBe(ITEMS.charges[kind] - 1);
  });

  it('ignores oil, sand and slow while it runs', () => {
    const { state, car } = boarded();
    step(state, () => FIRE);
    step(state, () => COAST, TICK_RATE);
    car.sandedTime = 1;
    car.slowedTime = 1;
    car.skid = 1;
    car.spin = 5;
    step(state, () => COAST, 10);
    expect(Math.hypot(car.vx, car.vy)).toBeGreaterThan(ITEMS.trainSpeed * 0.95);
    expect(car.spin).toBe(0);
  });

  it('ploughs a car in its way aside without slowing down, with one hit event', () => {
    const state = race(['a', 'b']);
    const [a, b] = state.cars as [CarState, CarState];
    Object.assign(a, { x: 1400, y: track.start.y, angle: 0, vx: 0, vy: 0 });
    Object.assign(b, { x: 1700, y: track.start.y + 4, angle: 0, vx: 200, vy: 0 });
    for (const c of [a, b]) c.s = track.centerline.project(c.x, c.y).s;
    giveItem(a, 'train');
    step(state, (c) => (c === a ? FIRE : { ...COAST, throttle: true }));
    const events: BumpEvent[] = [];
    let slowest = Infinity;
    for (let i = 0; i < TICK_RATE * 1.5; i++) {
      step(state, (c) => (c === a ? COAST : { ...COAST, throttle: true }));
      events.push(...state.bumps.filter((e) => e.kind === 'car'));
      if (i > 30) slowest = Math.min(slowest, Math.hypot(a.vx, a.vy));
    }
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ powered: true, train: true });
    expect(slowest).toBeGreaterThan(ITEMS.trainSpeed * 0.95);
    expect(Math.abs(b.y - a.y)).toBeGreaterThan(40); // shoved off its path
    expect(b.skid > 0 || Math.abs(b.spin) > 0 || b.x < a.x).toBe(true);
  });

  it('knocks a car that is already skidding (oil, a bump) just as hard, with a hit event', () => {
    const state = race(['a', 'b']);
    const [a, b] = state.cars as [CarState, CarState];
    Object.assign(a, { x: 1400, y: track.start.y, angle: 0, vx: 0, vy: 0 });
    Object.assign(b, { x: 1700, y: track.start.y + 4, angle: 0, vx: 0, vy: 0 });
    for (const c of [a, b]) c.s = track.centerline.project(c.x, c.y).s;
    giveItem(a, 'train');
    step(state, (c) => (c === a ? FIRE : COAST));
    const events: BumpEvent[] = [];
    for (let i = 0; i < TICK_RATE && events.length === 0; i++) {
      b.skid = ITEMS.oilSkid; // keeps skidding from an oil patch until the train arrives
      b.spin = 0;
      step(state, () => COAST);
      events.push(...state.bumps.filter((e) => e.kind === 'car'));
    }
    expect(events).toEqual([expect.objectContaining({ train: true })]);
    expect(Math.abs(b.spin)).toBeGreaterThan(1);
    expect(b.skid).toBeGreaterThanOrEqual(ITEMS.trainSkid - 2 / TICK_RATE);
  });

  it('is deterministic', () => {
    const play = () => {
      const state = field(4);
      for (const c of state.cars) giveItem(c, 'train');
      step(state, (c) => ({ ...COAST, throttle: true, steer: c.id === 'c1' ? 1 : -0.3, useItem: true }), TRAIN_TICKS + 30);
      return state.cars.map((c) => [c.x, c.y, c.angle, c.vx, c.vy]);
    };
    expect(play()).toEqual(play());
  });
});

describe('AI and the express train', () => {
  it('boards it straight away', () => {
    const state = race(['a']);
    const car = state.cars[0]!;
    expect(aiWantsTrain(car)).toBe(false);
    giveItem(car, 'train');
    expect(aiWantsTrain(car)).toBe(true);
    expect(aiRaceInput(track, state, car, AI_PROFILES[0]!).useItem).toBe(true);
    step(state, () => FIRE);
    expect(aiWantsTrain(car)).toBe(false);
  });
});
