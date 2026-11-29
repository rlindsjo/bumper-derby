import type { AiProfile } from './driver';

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

