import { DIFFICULTIES, type Difficulty } from '../ai/driver';
import { cleanName } from '../net/lobby';
import { RACE } from '../sim/game';
import { CAR_CLASS_IDS, type CarClassId } from '../sim/spec';

/** How a touch player steers: on-screen buttons only, or tilting the device (buttons still work). */
export type Steering = 'buttons' | 'tilt';

/** Everything chosen on the start menu. Pure data, so it can be stored and later shared with peers. */
export interface Settings {
  /** Index into TRACKS. */
  track: number;
  laps: number;
  /** Index into CAR_CHOICES (render/cars.ts): the player's car. */
  car: number;
  /** How the player's car is built (sim/spec.ts `CAR_CLASSES`). */
  carClass: CarClassId;
  /** Number of computer cars. */
  aiCars: number;
  /** How fast and watchful the AI cars are. */
  difficulty: Difficulty;
  steering: Steering;
  /** Bump and skid sounds. */
  sound: boolean;
  /** Shown to the other players in multiplayer; empty = "Player N". */
  name: string;
}

/** What the current build offers; settings are clamped to it. */
export interface SettingsLimits {
  tracks: number;
  /** Cars in the picker. */
  cars: number;
  maxAiCars: number;
}

export const MAX_LAPS = 9;
/** Computer cars in a new game: six racers including the player. */
export const DEFAULT_AI_CARS = 5;

export function defaultSettings(limits: SettingsLimits): Settings {
  return { track: 0, laps: RACE.laps, car: 0, carClass: 'allround', aiCars: Math.min(DEFAULT_AI_CARS, limits.maxAiCars), difficulty: 'normal', steering: 'buttons', sound: true, name: '' };
}

/**
 * Settings from untrusted data (e.g. localStorage written by an older version): every field
 * that is missing or out of range falls back to its default, the rest is kept.
 */
export function parseSettings(raw: unknown, limits: SettingsLimits): Settings {
  const d = defaultSettings(limits);
  const o = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const int = (v: unknown, min: number, max: number, fallback: number): number =>
    typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : fallback;
  return {
    track: int(o.track, 0, limits.tracks - 1, d.track),
    laps: int(o.laps, 1, MAX_LAPS, d.laps),
    car: int(o.car, 0, limits.cars - 1, d.car),
    carClass: CAR_CLASS_IDS.includes(o.carClass as CarClassId) ? (o.carClass as CarClassId) : d.carClass,
    aiCars: int(o.aiCars, 0, limits.maxAiCars, d.aiCars),
    difficulty: DIFFICULTIES.includes(o.difficulty as Difficulty) ? (o.difficulty as Difficulty) : d.difficulty,
    steering: o.steering === 'tilt' || o.steering === 'buttons' ? o.steering : d.steering,
    sound: typeof o.sound === 'boolean' ? o.sound : d.sound,
    name: typeof o.name === 'string' ? cleanName(o.name) : d.name,
  };
}

export type StepSetting = 'track' | 'car' | 'carClass' | 'laps' | 'aiCars' | 'difficulty';

/** The ◀/▶ buttons: tracks, cars and car types wrap around, laps, AI cars and difficulty stop at their limits. */
export function stepSetting(s: Settings, key: StepSetting, delta: number, limits: SettingsLimits): Settings {
  const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);
  const wrap = (v: number, n: number) => ((v % n) + n) % n;
  switch (key) {
    case 'track':
      return { ...s, track: wrap(s.track + delta, limits.tracks) };
    case 'car':
      return { ...s, car: wrap(s.car + delta, limits.cars) };
    case 'carClass':
      return { ...s, carClass: CAR_CLASS_IDS[wrap(CAR_CLASS_IDS.indexOf(s.carClass) + delta, CAR_CLASS_IDS.length)]! };
    case 'laps':
      return { ...s, laps: clamp(s.laps + delta, 1, MAX_LAPS) };
    case 'aiCars':
      return { ...s, aiCars: clamp(s.aiCars + delta, 0, limits.maxAiCars) };
    case 'difficulty':
      return { ...s, difficulty: DIFFICULTIES[clamp(DIFFICULTIES.indexOf(s.difficulty) + delta, 0, DIFFICULTIES.length - 1)]! };
  }
}

/** Which way the car picker stepped from `from` to `to` (wrapping round `cars`): 1, -1, or 0 for no change. */
export function carStep(from: number, to: number, cars: number): number {
  if (from === to) return 0;
  return (((to - from) % cars) + cars) % cars === 1 ? 1 : -1;
}
