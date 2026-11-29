import { describe, expect, it } from 'vitest';
import { LAST_LAP_SHOWN, hudTimes } from '../src/render/hud';
import { TICK_RATE, createGame } from '../src/sim/game';
import type { GameState } from '../src/sim/types';
import { track1 } from './helpers';

const track = track1();

/** A one-car race 2 s after GO (countdown 1 s), with the given lap ticks. */
function race(tick: number, lapTicks: number[], laps = 3): GameState {
  const state = createGame(track, ['a'], { laps, countdown: 1 });
  state.phase = 'racing';
  state.tick = tick;
  state.cars[0]!.lapTicks = lapTicks;
  return state;
}

describe('HUD times', () => {
  it('runs the race and lap clocks from GO, with no best lap yet', () => {
    const state = race(3 * TICK_RATE, []);
    expect(hudTimes(state, state.cars[0]!)).toEqual({ race: 2, lap: 2, lapLabel: 'LAP', best: null, newBest: false });
  });

  it('shows the last lap for a while after the line, then the new lap', () => {
    const lapDone = 31 * TICK_RATE; // a 30 s first lap
    let state = race(lapDone + TICK_RATE, [lapDone]);
    expect(hudTimes(state, state.cars[0]!)).toMatchObject({ lap: 30, lapLabel: 'LAST', best: 30, newBest: false });

    state = race(lapDone + LAST_LAP_SHOWN * TICK_RATE + 30, [lapDone]);
    expect(hudTimes(state, state.cars[0]!)).toMatchObject({ lap: LAST_LAP_SHOWN + 0.5, lapLabel: 'LAP', best: 30 });
  });

  it('flags a new best lap from the second lap on', () => {
    const first = 31 * TICK_RATE; // 30 s
    const second = first + 28 * TICK_RATE; // 28 s
    let state = race(second + 10, [first, second]);
    expect(hudTimes(state, state.cars[0]!)).toMatchObject({ lap: 28, lapLabel: 'LAST', best: 28, newBest: true });

    const slower = first + 33 * TICK_RATE;
    state = race(slower + 10, [first, slower]);
    expect(hudTimes(state, state.cars[0]!)).toMatchObject({ lap: 33, best: 30, newBest: false });
  });

  it('keeps showing the final lap once the car is home', () => {
    const ticks = [31, 61, 91].map((s) => s * TICK_RATE);
    const state = race(200 * TICK_RATE, ticks);
    state.cars[0]!.finishTick = ticks[2]!;
    expect(hudTimes(state, state.cars[0]!)).toMatchObject({ race: 90, lap: 30, lapLabel: 'LAST', best: 30 });
  });
});
