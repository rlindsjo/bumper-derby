import { describe, expect, it } from 'vitest';
import { RACE } from '../src/sim/game';
import { CAR_CLASS_IDS } from '../src/sim/spec';
import { DEFAULT_AI_CARS, carStep, MAX_LAPS, defaultSettings, parseSettings, stepSetting } from '../src/ui/settings';

const limits = { tracks: 3, cars: 4, maxAiCars: 2 };

describe('settings', () => {
  it('defaults to the standard race with six racers', () => {
    expect(DEFAULT_AI_CARS).toBe(5);
    expect(defaultSettings({ tracks: 3, cars: 25, maxAiCars: 7 })).toEqual({
      track: 0, laps: RACE.laps, car: 0, carClass: 'allround', aiCars: 5, difficulty: 'normal', steering: 'buttons', sound: true, name: '',
    });
  });

  it('defaults to all AI cars when the build has fewer than the default', () => {
    expect(defaultSettings(limits).aiCars).toBe(2);
  });

  it('keeps valid stored settings', () => {
    const s = { track: 2, laps: 5, car: 3, carClass: 'heavy', aiCars: 0, difficulty: 'hard', steering: 'tilt', sound: false, name: 'Zoe' };
    expect(parseSettings(s, limits)).toEqual(s);
  });

  it('replaces missing, invalid or out-of-range fields with defaults', () => {
    expect(parseSettings(null, limits)).toEqual(defaultSettings(limits));
    expect(parseSettings('junk', limits)).toEqual(defaultSettings(limits));
    expect(parseSettings({ track: 3, laps: 0, car: 4, carClass: 'tank', aiCars: 1.5, difficulty: 'insane', steering: 'wheel', sound: 'loud' }, limits)).toEqual(
      defaultSettings(limits),
    );
    // A track that no longer exists, but the laps are still fine
    expect(parseSettings({ track: 7, laps: 2 }, limits)).toEqual({ ...defaultSettings(limits), laps: 2 });
    // Settings stored before the car picker existed get the default car
    expect(parseSettings({ track: 1, laps: 3, aiCars: 2, steering: 'tilt', sound: false }, limits).car).toBe(0);
    expect(parseSettings({ car: -1 }, limits).car).toBe(0);
  });

  it('keeps a stored name short and drops one that is not text', () => {
    expect(parseSettings({ name: '  Speedy Gonzales Jr  ' }, limits).name).toBe('Speedy Gonza');
    expect(parseSettings({ name: 7 }, limits).name).toBe('');
  });

  it('wraps tracks and cars and clamps laps and AI cars when stepping', () => {
    const s = defaultSettings(limits);
    expect(stepSetting(s, 'track', -1, limits).track).toBe(2);
    expect(stepSetting({ ...s, track: 2 }, 'track', 1, limits).track).toBe(0);
    expect(stepSetting({ ...s, laps: 1 }, 'laps', -1, limits).laps).toBe(1);
    expect(stepSetting({ ...s, laps: MAX_LAPS }, 'laps', 1, limits).laps).toBe(MAX_LAPS);
    expect(stepSetting(s, 'car', -1, limits).car).toBe(3);
    expect(stepSetting({ ...s, car: 3 }, 'car', 1, limits).car).toBe(0);
    expect(stepSetting(s, 'carClass', 1, limits).carClass).toBe(CAR_CLASS_IDS[1]);
    expect(stepSetting(s, 'carClass', -1, limits).carClass).toBe(CAR_CLASS_IDS[CAR_CLASS_IDS.length - 1]);
    expect(stepSetting(s, 'aiCars', 1, limits).aiCars).toBe(2);
    expect(stepSetting({ ...s, aiCars: 0 }, 'aiCars', -1, limits).aiCars).toBe(0);
    expect(stepSetting(s, 'difficulty', 1, limits).difficulty).toBe('hard');
    expect(stepSetting(s, 'difficulty', -1, limits).difficulty).toBe('easy');
    expect(stepSetting({ ...s, difficulty: 'hard' }, 'difficulty', 1, limits).difficulty).toBe('hard');
    expect(stepSetting({ ...s, difficulty: 'easy' }, 'difficulty', -1, limits).difficulty).toBe('easy');
  });

  it('tells which way the car picker stepped, across the wrap too', () => {
    expect(carStep(3, 4, 25)).toBe(1);
    expect(carStep(24, 0, 25)).toBe(1);
    expect(carStep(0, 24, 25)).toBe(-1);
    expect(carStep(5, 5, 25)).toBe(0);
  });

  it('does not modify the settings it is given', () => {
    const s = defaultSettings(limits);
    stepSetting(s, 'laps', 1, limits);
    expect(s).toEqual(defaultSettings(limits));
  });
});
