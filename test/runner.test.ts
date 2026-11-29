import { describe, expect, it } from 'vitest';
import { AI_PROFILES } from '../src/ai/driver';
import type { Drivers } from '../src/net/drivers';
import { decode, encode, type InputMessage, type NetMessage, type SnapshotMessage } from '../src/net/protocol';
import { GuestRace, HostRace, LocalRace, SNAPSHOT_EVERY, type TickHooks } from '../src/net/race';
import { createGame } from '../src/sim/game';
import type { DriverInput, GameState } from '../src/sim/types';
import { track1 } from './helpers';

const track = track1();
const GAS: DriverInput = { throttle: true, brake: false, steer: 0 };
const CARS = ['ai1', 'p1', 'p2'];
const DRIVERS: Drivers = { ai: new Map([['ai1', AI_PROFILES[0]!]]), autopilot: AI_PROFILES[2]! };
const newGame = (): GameState => createGame(track, CARS, { countdown: 0.5, seed: 9 });
const noHooks: TickHooks = { before: () => {}, after: () => {} };
const speed = (state: GameState, id: string): number => {
  const car = state.cars.find((c) => c.id === id)!;
  return Math.hypot(car.vx, car.vy);
};

/** Messages one way, `delay` slots later, through JSON like the real channel. */
class Pipe<M extends NetMessage> {
  private queue: { at: number; data: string }[] = [];
  constructor(private readonly delay: number) {}
  send(now: number, m: M): void {
    this.queue.push({ at: now + this.delay, data: encode(m) });
  }
  take(now: number): NetMessage[] {
    const due = this.queue.filter((m) => m.at <= now);
    this.queue = this.queue.filter((m) => m.at > now);
    return due.map((m) => decode(m.data));
  }
}

describe('LocalRace', () => {
  it('steps one tick per slot with the player\'s input, between the hooks', () => {
    const race = new LocalRace(track, createGame(track, CARS, { countdown: 0 }), 'p1', DRIVERS);
    const calls: string[] = [];
    race.slot(GAS, { before: (s) => calls.push(`before ${s.tick}`), after: (s) => calls.push(`after ${s.tick}`) });
    expect(calls).toEqual(['before 0', 'after 1']);
    for (let i = 0; i < 30; i++) race.slot(GAS, noHooks);
    expect(speed(race.state, 'p1')).toBeGreaterThan(50);
    expect(speed(race.state, 'p2')).toBe(0); // nobody drives it
  });
});

describe('HostRace and GuestRace', () => {
  function run(slots: number, delay: number) {
    const now = { t: 0 };
    const down = new Pipe<SnapshotMessage>(delay);
    const up = new Pipe<InputMessage>(delay);
    const snapshots: SnapshotMessage[] = [];
    const host = new HostRace(track, newGame(), 'p1', DRIVERS, ['p2'], 5, (m) => {
      snapshots.push(m);
      down.send(now.t, m);
    });
    const guest = new GuestRace(track, newGame(), 'p2', DRIVERS, 5, (m) => up.send(now.t, m));
    const played: number[] = [];
    const guestHooks: TickHooks = { before: () => {}, after: (s) => played.push(s.tick) };
    for (; now.t < slots; now.t++) {
      for (const m of up.take(now.t)) host.receive(m);
      host.slot(GAS, noHooks);
      for (const m of down.take(now.t)) guest.receive(m);
      guest.slot(GAS, guestHooks);
    }
    return { host, guest, snapshots, played };
  }

  it(`host sends a snapshot of its race every ${SNAPSHOT_EVERY} ticks`, () => {
    const { snapshots } = run(20, 2);
    expect(snapshots.map((s) => s.state.tick)).toEqual([2, 4, 6, 8, 10, 12, 14, 16, 18, 20]);
    expect(snapshots.every((s) => s.race === 5)).toBe(true);
  });

  it('drives the guest\'s car on the host from the guest\'s inputs', () => {
    const { host, guest } = run(200, 3);
    expect(speed(host.state, 'p2')).toBeGreaterThan(100);
    const [h, g] = [host.state.cars.find((c) => c.id === 'p2')!, guest.state.cars.find((c) => c.id === 'p2')!];
    // The guest runs a little ahead of the host, so its car is a little further along
    expect(g.progress - h.progress).toBeGreaterThanOrEqual(0);
    expect(g.progress - h.progress).toBeLessThan(60);
  });

  it('never hands a guest tick to the hooks twice (replays after snapshots play nothing)', () => {
    const { played } = run(200, 4);
    for (let i = 1; i < played.length; i++) expect(played[i]!).toBeGreaterThan(played[i - 1]!);
    expect(played.length).toBeGreaterThan(150);
  });

  it('a guest ignores anything but snapshots from the host', () => {
    const guest = new GuestRace(track, newGame(), 'p2', DRIVERS, 5, () => {});
    expect(guest.receive({ type: 'input', race: 5, car: 'p1', inputs: [] }).size).toBe(0);
  });
});
