import type { DriverInput, GameState } from '../sim/types';

/**
 * Messages between host and guests during a race (see TODO item 12 for the model).
 * Ticks are sim ticks: "the input for tick t" is the one used by the `stepGame` call made
 * while `state.tick === t`.
 */

/** A driver input meant for one tick. */
export interface StampedInput {
  tick: number;
  input: DriverInput;
}

/** Guest → host, every tick: the guest's latest inputs, oldest first (repeated, so a lost packet costs nothing). */
export interface InputMessage {
  type: 'input';
  car: string;
  inputs: StampedInput[];
}

/** Host → guests, a few times per tick rate: the truth. */
export interface SnapshotMessage {
  type: 'snapshot';
  /** The host's game after `state.tick` ticks. */
  state: GameState;
  /** Each human car's latest input: what guests assume it keeps doing. */
  inputs: Record<string, DriverInput>;
  /**
   * Per guest car: how many ticks early its inputs arrived (worst since the last snapshot);
   * negative means too late. Missing until the host has heard from that guest.
   */
  leads: Record<string, number>;
  /** Per guest car: the newest input tick the host has received from it. */
  acks: Record<string, number>;
}

export type NetMessage = InputMessage | SnapshotMessage;

export function encode(message: NetMessage): string {
  return JSON.stringify(message);
}

/** Parses a message from a peer; throws on anything that isn't one. */
export function decode(data: string): NetMessage {
  const m: unknown = JSON.parse(data);
  if (typeof m === 'object' && m !== null) {
    const { type, car, inputs, state } = m as Record<string, unknown>;
    if (type === 'input' && typeof car === 'string' && Array.isArray(inputs)) return m as InputMessage;
    if (type === 'snapshot' && typeof state === 'object' && state !== null && typeof inputs === 'object') {
      return m as SnapshotMessage;
    }
  }
  throw new Error('Not a race message');
}
