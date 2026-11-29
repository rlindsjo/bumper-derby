import { TICK_RATE, lapTimes, raceTime } from '../sim/game';
import type { CarState, GameState } from '../sim/types';

/** Seconds the last lap's time stays up after crossing the line, before the new lap's clock runs. */
export const LAST_LAP_SHOWN = 3;

/** Clocks in the HUD panel, in seconds. */
export interface HudTimes {
  /** Race clock (the finish time once home). */
  race: number;
  /** The running lap, or the lap just completed while `lapLabel` is 'LAST'. */
  lap: number;
  lapLabel: 'LAP' | 'LAST';
  /** Fastest completed lap; null before the first one. */
  best: number | null;
  /** The lap just shown under 'LAST' is a new best (only from the second lap on, the first is trivially best). */
  newBest: boolean;
}

export function hudTimes(state: GameState, car: CarState): HudTimes {
  const laps = lapTimes(state, car);
  const best = laps.length > 0 ? Math.min(...laps) : null;
  const lastTick = car.lapTicks[car.lapTicks.length - 1];
  const race = raceTime(state, car);
  if (lastTick !== undefined && (car.finishTick !== null || state.tick - lastTick < LAST_LAP_SHOWN * TICK_RATE)) {
    const last = laps[laps.length - 1]!;
    return { race, lap: last, lapLabel: 'LAST', best, newBest: laps.length > 1 && last === best };
  }
  const lapStart = lastTick ?? state.startTick;
  const lapEnd = state.endTick ?? state.tick;
  return { race, lap: Math.max(lapEnd - lapStart, 0) / TICK_RATE, lapLabel: 'LAP', best, newBest: false };
}
