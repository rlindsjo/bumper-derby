import { angleTo } from '../sim/car';
import { stepGame } from '../sim/game';
import type { Track } from '../sim/track';
import { NO_INPUT, type DriverInput, type GameState } from '../sim/types';
import { tickInputs, type Drivers } from './drivers';
import type { InputMessage, SnapshotMessage, StampedInput } from './protocol';

/**
 * Host-authoritative netcode with guest-side prediction (TODO item 12).
 * No transport and no clock in here: the caller steps the sessions at the tick rate and
 * moves messages around, so all of it runs in tests over a fake link.
 */

/** How many of its latest inputs a guest sends every tick. */
export const INPUT_REDUNDANCY = 8;
/** Ticks early a guest's inputs should reach the host, as a margin for jitter. */
export const LEAD_TARGET = 2;
/** Arriving up to this many ticks more than `LEAD_TARGET` early is fine; beyond, the guest slows down. */
export const LEAD_SLACK = 3;
/**
 * A guest not heard from for this many ticks has let go of everything (it went back to the
 * menu, or its connection is gone): its car gets no input instead of repeating the last one.
 */
export const STALE_TICKS = 30;

/** A stale guest's input while its item button was down (see `HostSession.heldInput`). */
const STALE_HOLDING_ITEM: DriverInput = { ...NO_INPUT, useItem: true };

export class HostSession {
  readonly state: GameState;
  private readonly guests: ReadonlySet<string>;
  /** Inputs received for ticks still to come, per guest car. */
  private readonly pending = new Map<string, Map<number, DriverInput>>();
  /** Each guest's newest input for a tick already stepped (repeated while nothing newer is in). */
  private readonly last = new Map<string, StampedInput>();
  private readonly newest = new Map<string, number>();
  private readonly leads = new Map<string, number>();
  private local = new Map<string, DriverInput>();
  /** Per guest car: ticks its input for the tick hadn't arrived in time (for a debug readout). */
  readonly late = new Map<string, number>();

  constructor(
    private readonly track: Track,
    state: GameState,
    private readonly drivers: Drivers,
    guestCars: readonly string[],
    /** Race id (its seed), sent with every snapshot; inputs for another race are ignored. */
    readonly race = 0,
  ) {
    this.state = state;
    this.guests = new Set(guestCars);
    for (const car of guestCars) {
      this.pending.set(car, new Map());
      this.late.set(car, 0);
    }
  }

  /** Takes in a guest's inputs; unknown cars are ignored and late inputs only update its fallback. */
  receive(message: InputMessage): void {
    const pending = this.pending.get(message.car);
    if (!pending || message.race !== this.race || message.inputs.length === 0) return;
    let newest = -Infinity;
    for (const { tick, input } of message.inputs) {
      newest = Math.max(newest, tick);
      if (tick >= this.state.tick) pending.set(tick, input);
      else if (tick > (this.last.get(message.car)?.tick ?? -Infinity)) this.last.set(message.car, { tick, input });
    }
    this.newest.set(message.car, Math.max(newest, this.newest.get(message.car) ?? -Infinity));
    const lead = newest - this.state.tick;
    this.leads.set(message.car, Math.min(lead, this.leads.get(message.car) ?? Infinity));
  }

  /** Steps one tick with the host's own players' inputs (`local`) and whatever the guests sent. */
  step(local: ReadonlyMap<string, DriverInput>): void {
    const tick = this.state.tick;
    const humans = new Map(local);
    for (const car of this.guests) {
      const pending = this.pending.get(car)!;
      const arrived = pending.get(tick);
      if (arrived) this.last.set(car, { tick, input: arrived });
      else this.late.set(car, this.late.get(car)! + 1);
      // On the grid an input only decides the jump start, and a guest whose input is late
      // gets the benefit of the doubt rather than a penalty it may not have earned
      const onGrid = tick < this.state.startTick;
      humans.set(car, arrived ?? (onGrid ? NO_INPUT : this.heldInput(car)));
      for (const t of pending.keys()) if (t <= tick) pending.delete(t);
    }
    this.local = new Map(local);
    stepGame(this.track, this.state, tickInputs(this.track, this.state, humans, this.drivers));
  }

  /** The current game for the guests (a copy). Resets the worst-lead tracking. */
  snapshot(): SnapshotMessage {
    const inputs: Record<string, DriverInput> = Object.fromEntries(this.local);
    for (const car of this.guests) inputs[car] = this.heldInput(car);
    const message: SnapshotMessage = {
      type: 'snapshot',
      race: this.race,
      state: structuredClone(this.state),
      inputs,
      leads: Object.fromEntries(this.leads),
      acks: Object.fromEntries(this.newest),
    };
    this.leads.clear();
    return message;
  }

  /**
   * A guest's input for a tick its own input didn't arrive for: the last one, unless that is
   * stale. Even then the item button stays as it was: letting go of it here would make the
   * guest's next input, the button still down, count as a new press and cost another charge.
   */
  private heldInput(car: string): DriverInput {
    const last = this.last.get(car);
    if (!last) return NO_INPUT;
    if (this.state.tick - last.tick <= STALE_TICKS) return last.input;
    return last.input.useItem === true ? STALE_HOLDING_ITEM : NO_INPUT;
  }
}

/** How far a car was drawn from where the host's game puts it, for the renderer to fade out. */
export interface Correction {
  x: number;
  y: number;
  angle: number;
}

export class GuestSession {
  state: GameState;
  /** Own inputs not yet confirmed by a snapshot, by tick. */
  private readonly history = new Map<number, DriverInput>();
  /** Every other human's latest input from the host: assumed to be held. */
  private others = new Map<string, DriverInput>();
  /** Tick of the last snapshot taken in, so older ones arriving late are dropped. */
  private snapshotTick = -Infinity;
  /** Ticks the inputs arrive earlier than `LEAD_TARGET` (negative: too late), after the steps already taken. */
  private drift = 0;
  /** Extra (+1) and skipped (-1) ticks the host hasn't seen the effect of yet, by the tick they happened at. */
  private adjustments: { tick: number; delta: number }[] = [];
  /** Own newest input, for ticks replayed without one (after jumping ahead to the host). */
  private lastInput: DriverInput = NO_INPUT;

  constructor(
    private readonly track: Track,
    state: GameState,
    readonly car: string,
    private readonly drivers: Drivers,
    /** Race id (its seed): snapshots of another race are ignored. */
    readonly race = 0,
  ) {
    this.state = state;
  }

  /**
   * How many ticks to step in this tick's slot: usually 1; 2 while the guest's inputs reach the
   * host too late, 0 while they arrive needlessly early (which only adds input lag for nobody).
   */
  ticksDue(): number {
    if (this.drift < 0) {
      this.drift++;
      this.adjustments.push({ tick: this.state.tick, delta: 1 });
      return 2;
    }
    if (this.drift > LEAD_SLACK) {
      this.drift--;
      this.adjustments.push({ tick: this.state.tick, delta: -1 });
      return 0;
    }
    return 1;
  }

  /** Steps one tick with the guest's own input applied at once (no waiting for the host). */
  step(input: DriverInput): void {
    this.history.set(this.state.tick, input);
    this.lastInput = input;
    this.advance();
  }

  /** The inputs to send to the host after stepping. */
  outgoing(): InputMessage {
    const inputs: StampedInput[] = [];
    for (let tick = this.state.tick - INPUT_REDUNDANCY; tick < this.state.tick; tick++) {
      const input = this.history.get(tick);
      if (input) inputs.push({ tick, input });
    }
    return { type: 'input', race: this.race, car: this.car, inputs };
  }

  /**
   * Takes in the host's game: replaces the predicted one with it and replays the own inputs
   * since, up to the tick the guest was at. Returns, per car that moved, how far it jumped
   * (old minus new pose); empty for a snapshot older than the last one.
   *
   * Note: the replay leaves the last replayed tick's events (bumps, pickups, ...) in the state,
   * so the caller must not play those as new.
   */
  receive(snapshot: SnapshotMessage): Map<string, Correction> {
    const corrections = new Map<string, Correction>();
    if (snapshot.race !== this.race || snapshot.state.tick <= this.snapshotTick) return corrections;
    this.snapshotTick = snapshot.state.tick;

    const ack = snapshot.acks[this.car];
    const lead = snapshot.leads[this.car];
    if (ack !== undefined) this.adjustments = this.adjustments.filter((a) => a.tick >= ack);
    if (lead !== undefined) {
      const unseen = this.adjustments.reduce((sum, a) => sum + a.delta, 0);
      this.drift = lead - LEAD_TARGET + unseen;
    }

    const before = new Map(this.state.cars.map((c) => [c.id, c]));
    const target = Math.max(this.state.tick, snapshot.state.tick);
    this.state = structuredClone(snapshot.state);
    this.others = new Map(Object.entries(snapshot.inputs).filter(([id]) => id !== this.car));
    for (const tick of this.history.keys()) if (tick < this.state.tick) this.history.delete(tick);
    while (this.state.tick < target) this.advance();

    for (const car of this.state.cars) {
      const old = before.get(car.id);
      if (!old) continue;
      const jump = { x: old.x - car.x, y: old.y - car.y, angle: angleTo(car.angle, old.angle) };
      if (jump.x !== 0 || jump.y !== 0 || jump.angle !== 0) corrections.set(car.id, jump);
    }
    return corrections;
  }

  private advance(): void {
    const humans = new Map(this.others);
    humans.set(this.car, this.history.get(this.state.tick) ?? this.lastInput);
    stepGame(this.track, this.state, tickInputs(this.track, this.state, humans, this.drivers));
  }
}
