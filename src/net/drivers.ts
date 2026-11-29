import { aiRaceInput, type AiProfile } from '../ai/driver';
import type { Track } from '../sim/track';
import { NO_INPUT, type DriverInput, type GameState } from '../sim/types';

/** Who drives the cars that aren't steered by a human this tick. Must be the same on every peer. */
export interface Drivers {
  /** Computer-driven cars and their (difficulty-adjusted) profiles. */
  ai: ReadonlyMap<string, AiProfile>;
  /** Drives a human's car once it has crossed the finish line. */
  autopilot: AiProfile;
}

/**
 * Every car's input for the next tick: AI cars from the AI, human cars from `humans`
 * (no input if missing), and finished human cars from the autopilot.
 * Pure, so the host and every guest replaying a tick drive the cars the same way.
 */
export function tickInputs(
  track: Track,
  state: GameState,
  humans: ReadonlyMap<string, DriverInput>,
  drivers: Drivers,
): Map<string, DriverInput> {
  const inputs = new Map<string, DriverInput>();
  for (const car of state.cars) {
    const profile = drivers.ai.get(car.id);
    if (profile) inputs.set(car.id, aiRaceInput(track, state, car, profile));
    else if (car.finishTick !== null) inputs.set(car.id, aiRaceInput(track, state, car, drivers.autopilot));
    else inputs.set(car.id, humans.get(car.id) ?? NO_INPUT);
  }
  return inputs;
}
