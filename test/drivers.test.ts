import { describe, expect, it } from 'vitest';
import { AI_LANE_LIMIT, AI_MAX_PACE, DIFFICULTIES, aiRaceInput, withDifficulty } from '../src/ai/driver';
import { DRIVER_CARS, DRIVER_PICK_BIAS, DRIVER_PROFILES, driverWeight, toughness, weightedPick } from '../src/ai/drivers';
import { AI_NAMES, MAX_AI_CARS } from '../src/render/cars';
import { createGame, currentLap, stepGame, TICK_RATE } from '../src/sim/game';
import { CAR_CLASS_IDS, carClass } from '../src/sim/spec';
import { parseTrack } from '../src/sim/track';
import { TRACKS } from '../src/tracks/tracks';
import { realSurfaceMasks } from './helpers';

const names = Object.values(AI_NAMES).flat();

describe('driver profiles', () => {
  it('has a profile for every driver and none for drivers that do not exist', () => {
    expect(Object.keys(DRIVER_PROFILES).sort()).toEqual([...names].sort());
  });

  it('keeps every profile within what the AI handles', () => {
    for (const [name, p] of Object.entries(DRIVER_PROFILES)) {
      expect(Math.abs(p.lane), name).toBeLessThanOrEqual(AI_LANE_LIMIT);
      expect(p.pace, name).toBeGreaterThan(0.7);
      expect(p.pace, name).toBeLessThanOrEqual(AI_MAX_PACE);
      expect(p.lookAhead, name).toBeGreaterThan(100);
      expect(p.aggression, name).toBeGreaterThanOrEqual(0);
      expect(p.aggression, name).toBeLessThanOrEqual(1);
      expect(p.patchSight, name).toBeGreaterThanOrEqual(0);
    }
  });

  it('gets every driver round two laps of every track at hard in its own car type, a full grid at a time', () => {
    const packs = Array.from({ length: Math.ceil(names.length / MAX_AI_CARS) }, (_, i) => names.slice(i * MAX_AI_CARS, (i + 1) * MAX_AI_CARS));
    for (const def of TRACKS) {
      const t = parseTrack(def.map, realSurfaceMasks());
      for (const pack of packs) {
        const state = createGame(t, pack, { countdown: 0, specs: Object.fromEntries(pack.map((n) => [n, carClass(DRIVER_CARS[n]).spec])) });
        const profiles = pack.map((n) => withDifficulty(DRIVER_PROFILES[n]!, 'hard'));
        for (let tick = 0; tick < TICK_RATE * 150 && !state.cars.every((c) => currentLap(t, c) > 2); tick++) {
          stepGame(t, state, new Map(state.cars.map((c, i) => [c.id, aiRaceInput(t, state, c, profiles[i]!)])));
        }
        for (const car of state.cars) expect(currentLap(t, car), `${def.name} ${car.id}`).toBeGreaterThan(2);
      }
    }
  }, 60_000);
});

describe('drawing drivers', () => {
  const weakest = names.reduce((a, b) => (toughness(a) <= toughness(b) ? a : b));
  const toughest = names.reduce((a, b) => (toughness(a) >= toughness(b) ? a : b));

  it('rates a driver by its pace', () => {
    for (const n of names) expect(toughness(n)).toBe(DRIVER_PROFILES[n]!.pace);
    expect(toughness('Nobody')).toBe(0);
  });

  it('weighs every driver the same at normal, the tough ones up at hard and down at easy', () => {
    for (const n of names) expect(driverWeight(n, 'normal')).toBe(1);
    expect(driverWeight(weakest, 'hard')).toBeCloseTo(1);
    expect(driverWeight(toughest, 'hard')).toBeCloseTo(Math.exp(DRIVER_PICK_BIAS.hard));
    expect(driverWeight(toughest, 'easy')).toBeCloseTo(Math.exp(DRIVER_PICK_BIAS.easy));
    for (const a of names) {
      for (const b of names) {
        if (toughness(a) <= toughness(b)) continue;
        expect(driverWeight(a, 'hard')).toBeGreaterThan(driverWeight(b, 'hard'));
        expect(driverWeight(a, 'easy')).toBeLessThan(driverWeight(b, 'easy'));
      }
    }
    expect(DIFFICULTIES.every((d) => d in DRIVER_PICK_BIAS)).toBe(true);
  });

  it('picks each item as often as its weight', () => {
    const items = ['a', 'b', 'c'];
    const weight = (x: string) => ({ a: 1, b: 3, c: 0 })[x]!;
    const counts = { a: 0, b: 0, c: 0 } as Record<string, number>;
    for (let i = 0; i < 1000; i++) counts[weightedPick(items, weight, i / 1000)]!++;
    expect(counts).toEqual({ a: 250, b: 750, c: 0 });
    expect(weightedPick(items, weight, 0)).toBe('a');
    expect(weightedPick(['x'], () => 2, 0.999)).toBe('x');
  });
});

describe('driver cars', () => {
  it('gives every driver a car type that exists', () => {
    expect(Object.keys(DRIVER_CARS).sort()).toEqual([...names].sort());
    for (const [name, id] of Object.entries(DRIVER_CARS)) expect(CAR_CLASS_IDS, name).toContain(id);
  });

  it('puts every car type on the road', () => {
    expect(new Set(Object.values(DRIVER_CARS))).toEqual(new Set(CAR_CLASS_IDS));
  });
});
