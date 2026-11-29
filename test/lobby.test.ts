import { describe, expect, it } from 'vitest';
import {
  HOST_ID, MAX_CARS, SOLO_ID, gridIds, soloSetup, MAX_HUMANS, MAX_NAME, addPlayer, cleanName, freeCar, maxAiCars, newLobby, parseGuestMessage,
  parseHostMessage, raceSetup, removePlayer, setCar, setCarClass, setConnected, setName, withRules, type Lobby, type LobbyLimits,
} from '../src/net/lobby';
import type { CarClassId } from '../src/sim/spec';

const LIMITS: LobbyLimits = { tracks: 4, cars: 25, maxAiCars: 7, maxLaps: 9 };
const RULES = { track: 1, laps: 3, aiCars: 5, difficulty: 'normal' as const };
const lobby = (): Lobby => newLobby(RULES, 'Host', 0, 'allround', LIMITS, 42);
const join = (l: Lobby, id: string, car = 0, name = id, cls: CarClassId = 'allround'): Lobby => {
  const joined = addPlayer(l, id, name, car, cls, LIMITS);
  if (typeof joined === 'string') throw new Error(joined);
  return joined;
};

describe('lobby', () => {
  it('starts with the host alone, as p1', () => {
    expect(lobby().players).toEqual([{ id: HOST_ID, name: 'Host', car: 0, carClass: 'allround', connected: true }]);
  });

  it('carries the next race\'s seed through every change, as an unsigned 32-bit number', () => {
    const l = setName(setCar(join(lobby(), 'p2', 3), 'p2', 5, 1, LIMITS), 'p2', 'Bo');
    expect(withRules(l, { ...RULES, laps: 5 }, LIMITS).seed).toBe(42);
    expect(newLobby(RULES, 'Host', 0, 'allround', LIMITS, -1).seed).toBe(2 ** 32 - 1);
  });

  it('gives a joining guest the nearest free car if theirs is taken', () => {
    const l = join(join(lobby(), 'p2', 0), 'p3', 1);
    expect(l.players.map((p) => p.car)).toEqual([0, 1, 2]);
  });

  it(`takes at most ${MAX_HUMANS} players`, () => {
    let l = lobby();
    for (let i = 2; i <= MAX_HUMANS; i++) l = join(l, `p${i}`);
    expect(addPlayer(l, 'p9', 'Late', 3, 'heavy', LIMITS)).toMatch(/full/);
  });

  it(`keeps humans and AI to ${MAX_CARS} cars, cutting the AI cars as players join`, () => {
    let l = withRules(lobby(), { ...RULES, aiCars: 7 }, LIMITS);
    expect(l.aiCars).toBe(7);
    l = join(join(join(l, 'p2'), 'p3'), 'p4');
    expect(l.aiCars).toBe(4);
    expect(maxAiCars(l, LIMITS)).toBe(4);
    expect(withRules(l, { ...RULES, aiCars: 7 }, LIMITS).aiCars).toBe(4);
  });

  it('clamps the host\'s rules to what the build offers', () => {
    const l = withRules(lobby(), { track: 9, laps: 0, aiCars: -2, difficulty: 'wild' as never }, LIMITS);
    expect([l.track, l.laps, l.aiCars, l.difficulty]).toEqual([3, 1, 0, 'normal']);
  });

  it('steps a car change past cars other players have, in the direction asked', () => {
    const l = join(join(lobby(), 'p2', 1), 'p3', 2); // host 0, p2 1, p3 2
    expect(setCar(l, 'p3', 1, -1, LIMITS).players[2]!.car).toBe(24); // past 1 and 0, wrapping round
    expect(setCar(l, HOST_ID, 1, 1, LIMITS).players[0]!.car).toBe(3);
    expect(freeCar(l, 'p2', 1, 1, LIMITS.cars)).toBe(1); // your own car is free for you
  });

  it('renames, marks dropped connections, and removes guests but never the host', () => {
    let l = join(lobby(), 'p2');
    l = setName(l, 'p2', '  Zoe  ');
    l = setName(l, 'p2', '   '); // blank keeps the old name
    expect(l.players[1]!.name).toBe('Zoe');
    l = setConnected(l, 'p2', false);
    expect(l.players[1]!.connected).toBe(false);
    expect(removePlayer(l, 'p2').players).toHaveLength(1);
    expect(removePlayer(l, HOST_ID).players).toHaveLength(2);
  });

  it('names a guest who didn\'t type one, and keeps names short and printable', () => {
    expect(join(lobby(), 'p2', 3, '').players[1]!.name).toBe('Player 2');
    expect(cleanName('a\u0007b' + 'x'.repeat(40))).toHaveLength(MAX_NAME);
  });

  it('sets up the race with the connected players, their car types and the seed', () => {
    const l = setConnected(join(join(lobby(), 'p2', 4, 'p2', 'heavy'), 'p3', 6), 'p3', false);
    expect(raceSetup(l)).toEqual({
      ...RULES, seed: 42,
      players: [{ id: HOST_ID, name: 'Host', car: 0, carClass: 'allround' }, { id: 'p2', name: 'p2', car: 4, carClass: 'heavy' }],
    });
  });

  it('lets players pick the same car type, and turns an unknown one into the all-rounder', () => {
    const l = setCarClass(setCarClass(join(lobby(), 'p2', 4, 'p2', 'nimble'), HOST_ID, 'nimble'), 'p2', 'rocket' as CarClassId);
    expect(l.players.map((p) => p.carClass)).toEqual(['nimble', 'allround']);
    expect(join(lobby(), 'p2', 4, 'p2', 'tank' as CarClassId).players[1]!.carClass).toBe('allround');
  });
});

describe('race setup', () => {
  it('puts the AI cars ahead of the humans on the grid', () => {
    const setup = raceSetup(join(lobby(), 'p2'));
    expect(gridIds({ ...setup, aiCars: 2 }, ['ai1', 'ai2', 'ai3'])).toEqual(['ai1', 'ai2', HOST_ID, 'p2']);
  });

  it('makes a race for one player from the menu', () => {
    expect(soloSetup(RULES, '', 3, 'speedster', 9)).toEqual({ ...RULES, seed: 9, players: [{ id: SOLO_ID, name: 'You', car: 3, carClass: 'speedster' }] });
  });
});

describe('lobby messages', () => {
  it('accept well-formed guest messages only', () => {
    expect(parseGuestMessage(JSON.stringify({ type: 'hello', build: 'x', name: 'Zoe', car: 3, carClass: 'heavy' })))
      .toEqual({ type: 'hello', build: 'x', name: 'Zoe', car: 3, carClass: 'heavy' });
    expect(parseGuestMessage(JSON.stringify({ type: 'hello', build: 'x', name: 'Zoe', car: 3 }))).toEqual({ type: 'hello', build: 'x', name: 'Zoe', car: 3, carClass: 'allround' });
    expect(parseGuestMessage(JSON.stringify({ type: 'class', carClass: 'nimble' }))).toEqual({ type: 'class', carClass: 'nimble' });
    expect(parseGuestMessage(JSON.stringify({ type: 'class', carClass: { evil: 1 } }))).toBeNull();
    expect(parseGuestMessage(JSON.stringify({ type: 'class', carClass: 'tank' }))).toBeNull();
    expect(parseGuestMessage(JSON.stringify({ type: 'class' }))).toBeNull();
    expect(parseGuestMessage(JSON.stringify({ type: 'car', car: 2, delta: -1 }))).toEqual({ type: 'car', car: 2, delta: -1 });
    expect(parseGuestMessage(JSON.stringify({ type: 'car', car: 'red', delta: 1 }))).toBeNull();
    expect(parseGuestMessage(JSON.stringify({ type: 'hello', name: 'no build', car: 1 }))).toBeNull();
    expect(parseGuestMessage(JSON.stringify({ type: 'start' }))).toBeNull(); // only the host starts
    expect(parseGuestMessage('{broken')).toBeNull();
    expect(parseGuestMessage(new ArrayBuffer(4))).toBeNull();
  });

  it('read the host\'s messages', () => {
    expect(parseHostMessage(JSON.stringify({ type: 'welcome', id: 'p2' }))).toEqual({ type: 'welcome', id: 'p2' });
    expect(parseHostMessage(JSON.stringify({ type: 'lobby', lobby: lobby() }))).toEqual({ type: 'lobby', lobby: lobby() });
    expect(parseHostMessage(JSON.stringify({ type: 'menu', extra: 1 }))).toEqual({ type: 'menu' });
    expect(parseHostMessage(JSON.stringify({ type: 'hello' }))).toBeNull();
  });
});
