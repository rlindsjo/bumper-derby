import { stepGame } from '../sim/game';
import type { Track } from '../sim/track';
import type { DriverInput, GameState } from '../sim/types';
import { tickInputs, type Drivers } from './drivers';
import type { InputMessage, NetMessage, SnapshotMessage } from './protocol';
import { GuestSession, HostSession, type Correction } from './session';

/**
 * The race as this device runs it: alone, as the host, or as a guest. The caller calls
 * `slot` once per tick slot of its fixed-step loop with the local player's input; the runner
 * steps the game as many ticks as that takes (a guest now and then 0 or 2) and talks to the
 * other devices through the `send` callback it was given. No DOM, no clock: tested in Node.
 */
export interface RaceRunner {
  /** The game to show (a guest's is replaced by every snapshot, so read it each time). */
  readonly state: GameState;
  /** The local player's car id. */
  readonly me: string;
  slot(input: DriverInput, hooks: TickHooks): void;
}

export interface TickHooks {
  /** Before each tick is stepped (e.g. to keep the poses to draw from, or a countdown beep). */
  before(state: GameState): void;
  /**
   * After each new tick: its events (bumps, pickups, ...) are for effects and sound. Ticks a
   * guest replays after a snapshot don't come here, so nothing is played twice.
   */
  after(state: GameState): void;
}

/** Host → guests: a snapshot every this many ticks (30 a second). */
export const SNAPSHOT_EVERY = 2;

export class LocalRace implements RaceRunner {
  constructor(
    private readonly track: Track,
    readonly state: GameState,
    readonly me: string,
    private readonly drivers: Drivers,
  ) {}

  slot(input: DriverInput, hooks: TickHooks): void {
    hooks.before(this.state);
    stepGame(this.track, this.state, tickInputs(this.track, this.state, new Map([[this.me, input]]), this.drivers));
    hooks.after(this.state);
  }
}

export class HostRace implements RaceRunner {
  private readonly session: HostSession;

  constructor(
    track: Track,
    state: GameState,
    readonly me: string,
    drivers: Drivers,
    guestCars: readonly string[],
    race: number,
    /** Sends to every guest. */
    private readonly send: (message: SnapshotMessage) => void,
  ) {
    this.session = new HostSession(track, state, drivers, guestCars, race);
  }

  get state(): GameState {
    return this.session.state;
  }

  /** Per guest car: ticks its input came too late for (debug readout). */
  get late(): ReadonlyMap<string, number> {
    return this.session.late;
  }

  /** A message from a guest (anything but inputs is ignored). */
  receive(message: NetMessage): void {
    if (message.type === 'input') this.session.receive(message);
  }

  slot(input: DriverInput, hooks: TickHooks): void {
    hooks.before(this.state);
    this.session.step(new Map([[this.me, input]]));
    hooks.after(this.state);
    if (this.state.tick % SNAPSHOT_EVERY === 0) this.send(this.session.snapshot());
  }
}

export class GuestRace implements RaceRunner {
  private readonly session: GuestSession;

  constructor(
    track: Track,
    state: GameState,
    readonly me: string,
    drivers: Drivers,
    race: number,
    /** Sends to the host. */
    private readonly send: (message: InputMessage) => void,
  ) {
    this.session = new GuestSession(track, state, me, drivers, race);
  }

  get state(): GameState {
    return this.session.state;
  }

  /**
   * A message from the host. A snapshot replaces the game; returns how far each car jumped
   * (for the renderer to fade out), empty for anything else.
   */
  receive(message: NetMessage): Map<string, Correction> {
    return message.type === 'snapshot' ? this.session.receive(message) : new Map();
  }

  slot(input: DriverInput, hooks: TickHooks): void {
    for (let n = this.session.ticksDue(); n > 0; n--) {
      hooks.before(this.state);
      this.session.step(input);
      hooks.after(this.state);
    }
    this.send(this.session.outgoing());
  }
}
