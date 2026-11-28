import { describe, expect, it } from 'vitest';
import { RACE } from '../src/sim/game';
import { DEFAULT_AI_CARS, MAX_LAPS, defaultSettings, parseSettings, stepSetting } from '../src/ui/settings';

const limits = { tracks: 3, maxAiCars: 2 };

describe('settings', () => {
  it('defaults to the standard race with six racers', () => {
    expect(DEFAULT_AI_CARS).toBe(5);
    expect(defaultSettings({ tracks: 3, maxAiCars: 7 })).toEqual({
      track: 0, laps: RACE.laps, aiCars: 5, steering: 'buttons', sound: true,
    });
  });

  it('defaults to all AI cars when the build has fewer than the default', () => {
    expect(defaultSettings(limits).aiCars).toBe(2);
  });

  it('keeps valid stored settings', () => {
    const s = { track: 2, laps: 5, aiCars: 0, steering: 'tilt', sound: false };
    expect(parseSettings(s, limits)).toEqual(s);
  });

  it('replaces missing, invalid or out-of-range fields with defaults', () => {
    expect(parseSettings(null, limits)).toEqual(defaultSettings(limits));
    expect(parseSettings('junk', limits)).toEqual(defaultSettings(limits));
    expect(parseSettings({ track: 3, laps: 0, aiCars: 1.5, steering: 'wheel', sound: 'loud' }, limits)).toEqual(
      defaultSettings(limits),
    );
    // A track that no longer exists, but the laps are still fine
    expect(parseSettings({ track: 7, laps: 2 }, limits)).toEqual({ ...defaultSettings(limits), laps: 2 });
  });

  it('wraps tracks and clamps laps and AI cars when stepping', () => {
    const s = defaultSettings(limits);
    expect(stepSetting(s, 'track', -1, limits).track).toBe(2);
    expect(stepSetting({ ...s, track: 2 }, 'track', 1, limits).track).toBe(0);
    expect(stepSetting({ ...s, laps: 1 }, 'laps', -1, limits).laps).toBe(1);
    expect(stepSetting({ ...s, laps: MAX_LAPS }, 'laps', 1, limits).laps).toBe(MAX_LAPS);
    expect(stepSetting(s, 'aiCars', 1, limits).aiCars).toBe(2);
    expect(stepSetting({ ...s, aiCars: 0 }, 'aiCars', -1, limits).aiCars).toBe(0);
  });

  it('does not modify the settings it is given', () => {
    const s = defaultSettings(limits);
    stepSetting(s, 'laps', 1, limits);
    expect(s).toEqual(defaultSettings(limits));
  });
});
