import type { CarClassId } from '../sim/spec';
import type { AiProfile, Difficulty } from './driver';

/**
 * How every computer driver drives, by name (the names in `AI_NAMES`, render/cars.ts), so a
 * driver keeps its style whatever car slot it gets. Loosely after each driver's bio; tweak freely.
 */
export const DRIVER_PROFILES: Readonly<Record<string, AiProfile>> = {
  // Blue
  Frosty: { lane: -10, pace: 0.87, lookAhead: 205, aggression: 0.2, patchSight: 320 },
  'Big Wave': { lane: 45, pace: 0.85, lookAhead: 180, aggression: 0.7, patchSight: 240 },
  McSpeed: { lane: -45, pace: 0.9, lookAhead: 160, aggression: 0.5, patchSight: 200 },
  'Captain Q': { lane: 20, pace: 0.84, lookAhead: 210, aggression: 0.3, patchSight: 300 },
  Splash: { lane: -30, pace: 0.86, lookAhead: 185, aggression: 0.4, patchSight: 60 },
  // Green
  Pickle: { lane: 30, pace: 0.83, lookAhead: 175, aggression: 0.3, patchSight: 280 },
  Cactus: { lane: -20, pace: 0.84, lookAhead: 180, aggression: 0.85, patchSight: 220 },
  Tailgater: { lane: 0, pace: 0.87, lookAhead: 190, aggression: 0.9, patchSight: 240 },
  Gecko: { lane: 10, pace: 0.86, lookAhead: 215, aggression: 0.2, patchSight: 300 },
  Leapfrog: { lane: 50, pace: 0.88, lookAhead: 200, aggression: 0.4, patchSight: 260 },
  // Yellow
  Sunny: { lane: 35, pace: 0.85, lookAhead: 195, aggression: 0.1, patchSight: 300 },
  SkidALot: { lane: -50, pace: 0.89, lookAhead: 160, aggression: 0.4, patchSight: 200 },
  Mustard: { lane: -15, pace: 0.84, lookAhead: 180, aggression: 0.7, patchSight: 220 },
  Bumblebee: { lane: 25, pace: 0.85, lookAhead: 175, aggression: 0.6, patchSight: 260 },
  'Taxi Tom': { lane: -35, pace: 0.87, lookAhead: 210, aggression: 0.2, patchSight: 340 },
  // Black
  Midnight: { lane: 40, pace: 0.86, lookAhead: 195, aggression: 0.5, patchSight: 240 },
  Tarmac: { lane: 0, pace: 0.85, lookAhead: 200, aggression: 0.3, patchSight: 300 },
  Crowbar: { lane: -40, pace: 0.85, lookAhead: 175, aggression: 0.9, patchSight: 200 },
  Shadow: { lane: 20, pace: 0.89, lookAhead: 205, aggression: 0.3, patchSight: 320 },
  Nitro: { lane: 55, pace: 0.9, lookAhead: 185, aggression: 0.6, patchSight: 240 },
  // Red
  Ketchup: { lane: -25, pace: 0.86, lookAhead: 190, aggression: 0.5, patchSight: 260 },
  Sizzle: { lane: 15, pace: 0.88, lookAhead: 180, aggression: 0.4, patchSight: 260 },
  Hothead: { lane: -5, pace: 0.85, lookAhead: 170, aggression: 0.95, patchSight: 180 },
  Scorcher: { lane: -55, pace: 0.87, lookAhead: 185, aggression: 0.6, patchSight: 240 },
  Redline: { lane: 45, pace: 0.9, lookAhead: 190, aggression: 0.3, patchSight: 280 },
};

/**
 * The kind of car each computer driver races (sim/spec.ts), by name, to go with its style:
 * the bullies drive heavy cars, the speed freaks speedsters, the twitchy ones nimble cars.
 */
export const DRIVER_CARS: Readonly<Record<string, CarClassId>> = {
  Frosty: 'allround', 'Big Wave': 'heavy', McSpeed: 'speedster', 'Captain Q': 'allround', Splash: 'nimble',
  Pickle: 'nimble', Cactus: 'heavy', Tailgater: 'heavy', Gecko: 'nimble', Leapfrog: 'speedster',
  Sunny: 'allround', SkidALot: 'speedster', Mustard: 'heavy', Bumblebee: 'nimble', 'Taxi Tom': 'allround',
  Midnight: 'allround', Tarmac: 'heavy', Crowbar: 'heavy', Shadow: 'nimble', Nitro: 'speedster',
  Ketchup: 'allround', Sizzle: 'nimble', Hothead: 'heavy', Scorcher: 'speedster', Redline: 'speedster',
};

/**
 * How tough a driver is to beat: its pace. In test races (every driver, all tracks, items on)
 * pace decided the finishing order almost alone; aggression costs a little, lane and look-ahead
 * hardly matter.
 */
export function toughness(name: string): number {
  return DRIVER_PROFILES[name]?.pace ?? 0;
}

const paces = Object.values(DRIVER_PROFILES).map((p) => p.pace);
const MIN_PACE = Math.min(...paces);
const MAX_PACE = Math.max(...paces);

/**
 * Per difficulty, how strongly the race's drivers are drawn by toughness: the toughest
 * driver is e^bias times as likely to be picked as the weakest (negative: less likely).
 */
export const DRIVER_PICK_BIAS: Readonly<Record<Difficulty, number>> = { easy: -3, normal: 0, hard: 3 };

/** Relative chance of a driver being picked for a race at a difficulty (1 for the weakest). */
export function driverWeight(name: string, difficulty: Difficulty): number {
  const t = MAX_PACE > MIN_PACE ? (toughness(name) - MIN_PACE) / (MAX_PACE - MIN_PACE) : 0;
  return Math.exp(DRIVER_PICK_BIAS[difficulty] * t);
}

/** One of `items` (not empty), each as likely as its `weight`, for a random number `r` in [0, 1). */
export function weightedPick<T>(items: readonly T[], weight: (item: T) => number, r: number): T {
  const weights = items.map(weight);
  let left = r * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < items.length; i++) if ((left -= weights[i]!) < 0) return items[i]!;
  return items[items.length - 1]!;
}
