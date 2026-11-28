import { describe, expect, it } from 'vitest';
import { AI_BUMP_RANGE, AI_PROFILES, aiInput, aiRaceInput, aiWantsBump } from '../src/ai/driver';
import { createGame, currentLap, stepGame, TICK_RATE } from '../src/sim/game';
import { parseTrack } from '../src/sim/track';
import { TRACKS } from '../src/tracks/tracks';
import type { CarState } from '../src/sim/types';
import { realSurfaceMasks, track1 } from './helpers';

const track = track1();

describe('AI driver', () => {
  // Plain driving must never lose 5 s; in bump mode a car caught in a melee may lose more
  const cases = TRACKS.flatMap((t) => [
    [t.name, t, false, 5],
    [`${t.name} with bump mode`, t, true, 10],
  ] as const);
  it.each(cases)('gets a pack of AI cars around two laps of %s without getting stuck', (_name, def, bumping, maxStuck) => {
    const track = parseTrack(def.map, realSurfaceMasks());
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const state = createGame(track, ids, { countdown: 0 });
    const profile = (i: number) => AI_PROFILES[i % AI_PROFILES.length]!;
    const lastProgress = new Map(ids.map((id) => [id, { progress: -Infinity, tick: 0 }]));
    const input = (c: CarState, i: number) => (bumping ? aiRaceInput(track, state, c, profile(i)) : aiInput(track, c, profile(i)));

    for (let t = 0; t < TICK_RATE * 150 && !state.cars.every((c) => currentLap(track, c) > 2); t++) {
      stepGame(track, state, new Map(state.cars.map((c, i) => [c.id, input(c, i)])));
      for (const car of state.cars) {
        const last = lastProgress.get(car.id)!;
        if (car.progress > last.progress + 50) lastProgress.set(car.id, { progress: car.progress, tick: t });
        expect(t - last.tick, `${car.id} stuck at tick ${t}`).toBeLessThan(TICK_RATE * maxStuck);
      }
    }
    for (const car of state.cars) expect(currentLap(track, car), car.id).toBeGreaterThan(2);
  });

  it('reverses out when facing the wrong way at a standstill', () => {
    const car = createGame(track, ['a']).cars[0]!;
    car.angle += Math.PI; // facing backwards
    const input = aiInput(track, car, AI_PROFILES[0]!);
    expect(input.brake).toBe(true);
    expect(input.throttle).toBe(false);
  });

  describe('bump mode', () => {
    /** a on the start straight heading east, b placed relative to it. */
    function pair(dx: number, dy: number) {
      const state = createGame(track, ['a', 'b'], { countdown: 0 });
      state.phase = 'racing';
      const [a, b] = state.cars as [CarState, CarState];
      Object.assign(a, { x: 2000, y: track.start.y, angle: 0, vx: 200 }); // catching up on b
      Object.assign(b, { x: 2000 + dx, y: track.start.y + dy, angle: 0 });
      return { state, a, b };
    }

    it('fires at a car right in front', () => {
      const { state, a } = pair(60, 5);
      expect(aiWantsBump(state, a)).toBe(true);
      expect(aiRaceInput(track, state, a, AI_PROFILES[0]!).useItem).toBe(true);
    });

    it('holds fire for a car in front that it is not catching up on', () => {
      const { state, a, b } = pair(60, 0);
      b.vx = a.vx;
      expect(aiWantsBump(state, a)).toBe(false);
    });

    it('holds fire for cars behind, beside or out of range', () => {
      expect(aiWantsBump(pair(-60, 0).state, pair(-60, 0).a)).toBe(false);
      const side = pair(0, 50);
      expect(aiWantsBump(side.state, side.a)).toBe(false);
      const far = pair(AI_BUMP_RANGE + 20, 0);
      expect(aiWantsBump(far.state, far.a)).toBe(false);
    });

    it('holds fire without charges, while already in bump mode, and on the grid', () => {
      const empty = pair(60, 0);
      empty.a.item = null;
      expect(aiWantsBump(empty.state, empty.a)).toBe(false);
      const active = pair(60, 0);
      active.a.bumpTime = 1;
      expect(aiWantsBump(active.state, active.a)).toBe(false);
      const grid = pair(60, 0);
      grid.state.phase = 'countdown';
      expect(aiRaceInput(track, grid.state, grid.a, AI_PROFILES[0]!).useItem).toBeFalsy();
    });
  });
});
