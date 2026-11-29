import { describe, expect, it } from 'vitest';
import { AI_LANE_LIMIT, AI_MAX_PACE, aiRaceInput, withDifficulty } from '../src/ai/driver';
import { DRIVER_PROFILES } from '../src/ai/drivers';
import { AI_NAMES, MAX_AI_CARS } from '../src/render/cars';
import { createGame, currentLap, stepGame, TICK_RATE } from '../src/sim/game';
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

  it('gets every driver round two laps of every track at hard, a full grid at a time', () => {
    const packs = Array.from({ length: Math.ceil(names.length / MAX_AI_CARS) }, (_, i) => names.slice(i * MAX_AI_CARS, (i + 1) * MAX_AI_CARS));
    for (const def of TRACKS) {
      const t = parseTrack(def.map, realSurfaceMasks());
      for (const pack of packs) {
        const state = createGame(t, pack, { countdown: 0 });
        const profiles = pack.map((n) => withDifficulty(DRIVER_PROFILES[n]!, 'hard'));
        for (let tick = 0; tick < TICK_RATE * 150 && !state.cars.every((c) => currentLap(t, c) > 2); tick++) {
          stepGame(t, state, new Map(state.cars.map((c, i) => [c.id, aiRaceInput(t, state, c, profiles[i]!)])));
        }
        for (const car of state.cars) expect(currentLap(t, car), `${def.name} ${car.id}`).toBeGreaterThan(2);
      }
    }
  }, 60_000);
});
