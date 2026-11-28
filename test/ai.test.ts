import { describe, expect, it } from 'vitest';
import { AI_PROFILES, aiInput } from '../src/ai/driver';
import { createGame, currentLap, stepGame, TICK_RATE } from '../src/sim/game';
import { parseTrack } from '../src/sim/track';
import { TRACKS } from '../src/tracks/tracks';
import { realSurfaceMasks, track1 } from './helpers';

const track = track1();

describe('AI driver', () => {
  it.each(TRACKS.map((t) => [t.name, t] as const))('gets a pack of AI cars around two laps of %s without getting stuck', (_name, def) => {
    const track = parseTrack(def.map, realSurfaceMasks());
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const state = createGame(track, ids, { countdown: 0 });
    const profile = (i: number) => AI_PROFILES[i % AI_PROFILES.length]!;
    const lastProgress = new Map(ids.map((id) => [id, { progress: -Infinity, tick: 0 }]));

    for (let t = 0; t < TICK_RATE * 150 && !state.cars.every((c) => currentLap(track, c) > 2); t++) {
      stepGame(track, state, new Map(state.cars.map((c, i) => [c.id, aiInput(track, c, profile(i))])));
      for (const car of state.cars) {
        const last = lastProgress.get(car.id)!;
        if (car.progress > last.progress + 50) lastProgress.set(car.id, { progress: car.progress, tick: t });
        // No car may go 5 s without making progress
        expect(t - last.tick, `${car.id} stuck at tick ${t}`).toBeLessThan(TICK_RATE * 5);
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
});
