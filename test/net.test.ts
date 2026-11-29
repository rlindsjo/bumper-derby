import { describe, expect, it } from 'vitest';
import { AI_PROFILES, aiRaceInput } from '../src/ai/driver';
import { tickInputs, type Drivers } from '../src/net/drivers';
import { decode, encode, type NetMessage } from '../src/net/protocol';
import { GuestSession, HostSession, INPUT_REDUNDANCY, LEAD_SLACK, LEAD_TARGET, STALE_TICKS } from '../src/net/session';
import { createGame, TICK_RATE } from '../src/sim/game';
import { ITEMS, giveItem } from '../src/sim/items';
import { nextRandom } from '../src/sim/random';
import { NO_INPUT, type DriverInput, type GameState } from '../src/sim/types';
import { track1 } from './helpers';

const track = track1();
const GAS: DriverInput = { throttle: true, brake: false, steer: 0 };
const CARS = ['ai1', 'ai2', 'host', 'guest'];
const DRIVERS: Drivers = {
  ai: new Map([['ai1', AI_PROFILES[0]!], ['ai2', AI_PROFILES[1]!]]),
  autopilot: AI_PROFILES[2]!,
};
const newGame = (): GameState => createGame(track, CARS, { countdown: 1, seed: 7 });

/** One direction of a network: messages arrive `delay` ticks later (as JSON), a share of them never. */
class FakeLink {
  private queue: { at: number; data: string }[] = [];
  private readonly rng: { rng: number };
  constructor(private readonly delay: number, private readonly loss = 0, seed = 1) {
    this.rng = { rng: seed };
  }
  send(now: number, message: NetMessage): void {
    if (this.loss > 0 && nextRandom(this.rng) < this.loss) return;
    this.queue.push({ at: now + this.delay, data: encode(message) });
  }
  receive(now: number): NetMessage[] {
    const due = this.queue.filter((m) => m.at <= now);
    this.queue = this.queue.filter((m) => m.at > now);
    return due.map((m) => decode(m.data));
  }
}

interface Race {
  host: HostSession;
  guest: GuestSession;
  /** The host's game after each tick, by tick. */
  hostHistory: Map<number, GameState>;
  /** The guest's game as it first predicted each tick, by tick. */
  guestHistory: Map<number, GameState>;
  /** Corrections from every snapshot the guest took in. */
  corrections: Map<string, unknown>[];
}

/**
 * Runs a host and a guest side by side for `ticks` host ticks, a snapshot every 2 ticks.
 * The guest drives like an AI on its own predicted game (so its inputs keep changing).
 */
function race(options: {
  ticks: number;
  delay: number;
  loss?: number;
  hostInput?: (tick: number) => DriverInput;
}): Race {
  const host = new HostSession(track, newGame(), DRIVERS, ['guest']);
  const guest = new GuestSession(track, newGame(), 'guest', DRIVERS);
  const up = new FakeLink(options.delay, options.loss, 3);
  const down = new FakeLink(options.delay, options.loss, 5);
  const hostHistory = new Map<number, GameState>();
  const guestHistory = new Map<number, GameState>();
  const corrections: Map<string, unknown>[] = [];
  const hostInput = options.hostInput ?? (() => GAS);

  for (let now = 0; now < options.ticks; now++) {
    for (const m of up.receive(now)) if (m.type === 'input') host.receive(m);
    host.step(new Map([['host', hostInput(host.state.tick)]]));
    hostHistory.set(host.state.tick, structuredClone(host.state));
    if (now % 2 === 0) down.send(now, host.snapshot());

    for (const m of down.receive(now)) if (m.type === 'snapshot') corrections.push(guest.receive(m));
    for (let n = guest.ticksDue(); n > 0; n--) {
      const me = guest.state.cars.find((c) => c.id === 'guest')!;
      const input = aiRaceInput(track, guest.state, me, AI_PROFILES[3]!);
      guest.step(input);
      guestHistory.set(guest.state.tick, structuredClone(guest.state));
    }
    up.send(now, guest.outgoing());
  }
  return { host, guest, hostHistory, guestHistory, corrections };
}

const carsOf = (state: GameState) => state.cars.map(({ id, x, y, angle, vx, vy }) => ({ id, x, y, angle, vx, vy }));

describe('tickInputs', () => {
  it('drives AI cars by their profile, humans by their input, finished humans by the autopilot', () => {
    const state = createGame(track, CARS, { countdown: 0 });
    const inputs = tickInputs(track, state, new Map([['host', GAS]]), DRIVERS);
    const ai1 = state.cars.find((c) => c.id === 'ai1')!;
    expect(inputs.get('ai1')).toEqual(aiRaceInput(track, state, ai1, DRIVERS.ai.get('ai1')!));
    expect(inputs.get('host')).toBe(GAS);
    expect(inputs.get('guest')).toBe(NO_INPUT);

    const host = state.cars.find((c) => c.id === 'host')!;
    host.finishTick = 0;
    expect(tickInputs(track, state, new Map([['host', GAS]]), DRIVERS).get('host')).toEqual(
      aiRaceInput(track, state, host, DRIVERS.autopilot),
    );
  });
});

describe('protocol', () => {
  it('round-trips messages and rejects anything else', () => {
    const message: NetMessage = { type: 'input', race: 0, car: 'guest', inputs: [{ tick: 3, input: GAS }] };
    expect(decode(encode(message))).toEqual(message);
    expect(() => decode('{"type":"chat"}')).toThrow();
    expect(() => decode('null')).toThrow();
    expect(() => decode('not json')).toThrow();
    expect(() => decode('{"type":"input","car":"guest","inputs":[]}')).toThrow(); // no race id
  });
});

describe('HostSession', () => {
  const guestSpeed = (host: HostSession) => Math.hypot(host.state.cars[3]!.vx, host.state.cars[3]!.vy);

  it('uses a guest input stamped for the tick, and keeps repeating the last one until a newer arrives', () => {
    const host = new HostSession(track, createGame(track, CARS, { countdown: 0 }), DRIVERS, ['guest']);
    host.receive({ type: 'input', race: 0, car: 'guest', inputs: [{ tick: 0, input: GAS }] });
    for (let i = 0; i < 30; i++) host.step(new Map());
    expect(guestSpeed(host)).toBeGreaterThan(100); // gas held on from tick 0
  });

  it('ignores inputs for ticks already stepped (except as the fallback) and from unknown cars', () => {
    const host = new HostSession(track, createGame(track, CARS, { countdown: 0 }), DRIVERS, ['guest']);
    for (let i = 0; i < 10; i++) host.step(new Map());
    host.receive({ type: 'input', race: 0, car: 'stranger', inputs: [{ tick: 10, input: GAS }] });
    host.receive({ type: 'input', race: 0, car: 'guest', inputs: [{ tick: 5, input: { ...GAS, steer: 1 } }] });
    host.step(new Map());
    // The late input wasn't used for tick 5, but is the guest's best guess now
    expect(host.snapshot().inputs.guest).toEqual({ ...GAS, steer: 1 });
    expect(host.state.cars.some((c) => c.id === 'stranger')).toBe(false);
  });

  it('lets go of a guest\'s controls once it has been silent too long', () => {
    const host = new HostSession(track, createGame(track, CARS, { countdown: 0 }), DRIVERS, ['guest']);
    host.receive({ type: 'input', race: 0, car: 'guest', inputs: [{ tick: 0, input: GAS }] });
    for (let i = 0; i < STALE_TICKS; i++) host.step(new Map());
    expect(host.snapshot().inputs.guest).toBe(GAS);
    host.step(new Map());
    expect(host.snapshot().inputs.guest).toBe(NO_INPUT);
  });

  it('keeps a silent guest\'s item button as it was, so a held press costs only one charge', () => {
    const state = createGame(track, CARS, { countdown: 0 });
    const car = state.cars.find((c) => c.id === 'guest')!;
    giveItem(car, 'bump');
    const host = new HostSession(track, state, DRIVERS, ['guest']);
    const HOLD: DriverInput = { ...NO_INPUT, useItem: true };
    host.receive({ type: 'input', race: 0, car: 'guest', inputs: [{ tick: 0, input: HOLD }] });
    // Goes silent with the button still down, until long after that charge's bump mode ran out
    for (let i = 0; i < STALE_TICKS + ITEMS.bumpDuration * TICK_RATE; i++) host.step(new Map());
    host.receive({ type: 'input', race: 0, car: 'guest', inputs: [{ tick: host.state.tick, input: HOLD }] });
    host.step(new Map());
    expect(car.charges).toBe(ITEMS.charges.bump - 1);
  });

  it('ignores inputs meant for another race', () => {
    const host = new HostSession(track, createGame(track, CARS, { countdown: 0 }), DRIVERS, ['guest'], 42);
    host.receive({ type: 'input', race: 41, car: 'guest', inputs: [{ tick: 0, input: GAS }] });
    host.step(new Map());
    expect(host.snapshot()).toMatchObject({ race: 42, inputs: { guest: NO_INPUT } });
  });

  it('reports how early each guest\'s inputs arrive (the worst since the last snapshot)', () => {
    const host = new HostSession(track, newGame(), DRIVERS, ['guest']);
    for (let i = 0; i < 10; i++) host.step(new Map());
    host.receive({ type: 'input', race: 0, car: 'guest', inputs: [{ tick: 14, input: GAS }] });
    host.receive({ type: 'input', race: 0, car: 'guest', inputs: [{ tick: 9, input: GAS }] });
    const snap = host.snapshot();
    expect(snap.leads.guest).toBe(-1);
    expect(snap.acks.guest).toBe(14);
    expect(host.snapshot().leads.guest).toBeUndefined();
  });

  describe('jump start with a late input for the last tick before GO', () => {
    const OFF: DriverInput = NO_INPUT;
    /** Guest revs through the countdown; its input for the last tick only arrives after it was stepped. */
    function lateLastInput(last: DriverInput): HostSession {
      const host = new HostSession(track, newGame(), DRIVERS, ['guest']);
      const end = host.state.startTick - 1;
      for (let tick = 0; tick < end; tick++) {
        host.receive({ type: 'input', race: 0, car: 'guest', inputs: [{ tick, input: GAS }] });
        host.step(new Map());
      }
      host.step(new Map()); // tick `end`: nothing in yet
      host.receive({ type: 'input', race: 0, car: 'guest', inputs: [{ tick: end, input: last }] });
      host.step(new Map()); // GO
      return host;
    }
    const guestCar = (host: HostSession) => host.state.cars.find((c) => c.id === 'guest')!;

    it('does not penalise a guest that let go on that tick', () => {
      const host = lateLastInput(OFF);
      expect(host.state.phase).toBe('racing');
      expect(guestCar(host).penalty).toBe(0);
    });

    it('does not penalise a guest still on the throttle either (benefit of the doubt)', () => {
      expect(guestCar(lateLastInput(GAS)).penalty).toBe(0);
    });

    it('still penalises a guest whose input arrived in time', () => {
      const host = new HostSession(track, newGame(), DRIVERS, ['guest']);
      for (let tick = 0; tick <= host.state.startTick; tick++) {
        host.receive({ type: 'input', race: 0, car: 'guest', inputs: [{ tick, input: GAS }] });
        host.step(new Map());
      }
      expect(guestCar(host).penalty).toBeGreaterThan(0);
    });
  });

  it('sends a copy, not its live game', () => {
    const host = new HostSession(track, newGame(), DRIVERS, ['guest']);
    const snap = host.snapshot();
    host.step(new Map());
    expect(snap.state.tick).toBe(0);
  });
});

describe('GuestSession', () => {
  it('moves its own car at once, before hearing from the host', () => {
    const guest = new GuestSession(track, createGame(track, CARS, { countdown: 0 }), 'guest', DRIVERS);
    for (let i = 0; i < 10; i++) guest.step(GAS);
    const me = guest.state.cars.find((c) => c.id === 'guest')!;
    expect(Math.hypot(me.vx, me.vy)).toBeGreaterThan(0);
  });

  it(`sends its last ${INPUT_REDUNDANCY} inputs, stamped with their ticks`, () => {
    const guest = new GuestSession(track, newGame(), 'guest', DRIVERS);
    for (let i = 0; i < 20; i++) guest.step(i % 2 ? GAS : NO_INPUT);
    const { inputs } = guest.outgoing();
    expect(inputs.map((i) => i.tick)).toEqual([12, 13, 14, 15, 16, 17, 18, 19]);
    expect(inputs[7]!.input).toBe(GAS);
  });

  it('drops a snapshot older than the last one', () => {
    const host = new HostSession(track, newGame(), DRIVERS, ['guest']);
    const old = host.snapshot();
    for (let i = 0; i < 5; i++) host.step(new Map());
    const guest = new GuestSession(track, newGame(), 'guest', DRIVERS);
    guest.receive(host.snapshot());
    expect(guest.receive(old).size).toBe(0);
    expect(guest.state.tick).toBe(5);
  });

  it('ignores snapshots of another race and stamps its inputs with its own', () => {
    const old = new HostSession(track, newGame(), DRIVERS, ['guest'], 1);
    for (let i = 0; i < 50; i++) old.step(new Map());
    const guest = new GuestSession(track, newGame(), 'guest', DRIVERS, 2);
    expect(guest.receive(old.snapshot()).size).toBe(0);
    expect(guest.state.tick).toBe(0);
    guest.step(GAS);
    expect(guest.outgoing().race).toBe(2);
  });

  it('catches up with a host that is ahead', () => {
    const host = new HostSession(track, newGame(), DRIVERS, ['guest']);
    for (let i = 0; i < 30; i++) host.step(new Map());
    const guest = new GuestSession(track, newGame(), 'guest', DRIVERS);
    guest.receive(host.snapshot());
    expect(guest.state.tick).toBe(30);
  });
});

describe('host and guest over a link', () => {
  it('the guest predicts the host\'s game exactly while nobody changes their mind unexpectedly', () => {
    // The host holds the gas, so the guest's guess for the host car is right; the guest's own
    // inputs reach the host in time once the lead has settled
    const { guestHistory, hostHistory } = race({ ticks: 400, delay: 3 });
    for (let tick = 100; tick < 390; tick++) expect(carsOf(guestHistory.get(tick)!)).toEqual(carsOf(hostHistory.get(tick)!));
  });

  it('settles the guest just far enough ahead that its inputs arrive in time', () => {
    for (const delay of [1, 4, 9]) {
      const { host, guest } = race({ ticks: 600, delay });
      const lead = host.snapshot().leads.guest!;
      expect(lead).toBeGreaterThanOrEqual(LEAD_TARGET - 1);
      expect(lead).toBeLessThanOrEqual(LEAD_TARGET + LEAD_SLACK + 1);
      // Ahead of the host by about the round trip plus the margin
      expect(guest.state.tick - host.state.tick).toBeGreaterThan(delay);
    }
  });

  it('misses few guest inputs with 20 % packet loss, thanks to the repeats', () => {
    // A lost packet only costs an input when every packet carrying it before it is due gets
    // lost too; without the repeats about every fifth input would come too late
    const lossy = race({ ticks: 600, delay: 3, loss: 0.2 });
    expect(lossy.host.late.get('guest')!).toBeLessThan(600 * 0.03);
    // Without loss, inputs are only late at the start, while the guest settles its lead
    expect(race({ ticks: 600, delay: 3 }).host.late.get('guest')).toBe(race({ ticks: 100, delay: 3 }).host.late.get('guest'));
  });

  it('corrects a wrong guess about another human and then agrees with the host again', () => {
    // The host swerves now and then, which the guest can only learn about from snapshots
    const hostInput = (tick: number): DriverInput => ({ ...GAS, steer: Math.floor(tick / 40) % 2 ? 0.6 : -0.3 });
    const { guestHistory, hostHistory, corrections } = race({ ticks: 300, delay: 3, hostInput });
    expect(corrections.some((c) => c.has('host'))).toBe(true);
    // Snapshots keep the guest's guess for the host's car close to the truth
    const car = (s: GameState) => s.cars.find((c) => c.id === 'host')!;
    for (let tick = 100; tick < 290; tick++) {
      const [guessed, truth] = [car(guestHistory.get(tick)!), car(hostHistory.get(tick)!)];
      expect(Math.hypot(guessed.x - truth.x, guessed.y - truth.y)).toBeLessThan(40);
    }
  });
});
