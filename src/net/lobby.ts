import { DIFFICULTIES, type Difficulty } from '../ai/driver';
import { CAR_CLASS_IDS, carClass, type CarClassId } from '../sim/spec';

/**
 * The multiplayer lobby (TODO item 12, step 3): who is in, with which car, and the race the
 * host has set up. The host owns it and sends every change to the guests, who only ask for
 * car changes. Pure, so it is tested in Node; room.ts moves the messages.
 */

/** Most human players in a race (host included). */
export const MAX_HUMANS = 4;
/** Most cars on the grid, humans and AI together. */
export const MAX_CARS = 8;
/** Longest player name. */
export const MAX_NAME = 12;

/** The parts of the start menu the host decides for everyone. */
export interface RaceRules {
  /** Index into TRACKS. */
  track: number;
  laps: number;
  aiCars: number;
  difficulty: Difficulty;
}

/** What this build offers (the same numbers as the menu's `SettingsLimits`). */
export interface LobbyLimits {
  tracks: number;
  /** Cars in the picker. */
  cars: number;
  maxAiCars: number;
  maxLaps: number;
}

export interface LobbyPlayer {
  /** Car id in the race: "p1" is the host, guests get "p2", "p3", … in joining order. */
  id: string;
  name: string;
  /** Index into CAR_CHOICES; no two players share one. */
  car: number;
  /** How the car is built (sim/spec.ts); any number of players may pick the same. */
  carClass: CarClassId;
  /** False while the connection is down (it may come back). */
  connected: boolean;
}

export interface Lobby extends RaceRules {
  /**
   * Seed of the next race, so every device shows the grid (the drivers drawn from it) that
   * will race; the host changes it once a race has started.
   */
  seed: number;
  /** The host first, then the guests in joining order. */
  players: LobbyPlayer[];
}

/** Everything every device needs to start the same race. */
export interface RaceSetup extends RaceRules {
  seed: number;
  players: { id: string; name: string; car: number; carClass: CarClassId }[];
}

export const HOST_ID = 'p1';

export function newLobby(rules: RaceRules, hostName: string, hostCar: number, hostClass: CarClassId, limits: LobbyLimits, seed: number): Lobby {
  const host: LobbyPlayer = { id: HOST_ID, name: cleanName(hostName), car: hostCar, carClass: carClass(hostClass).id, connected: true };
  return withRules({ ...rules, seed: seed >>> 0, players: [host] }, rules, limits);
}

/** Most AI cars that fit next to the lobby's players. */
export function maxAiCars(lobby: Pick<Lobby, 'players'>, limits: LobbyLimits): number {
  return Math.max(0, Math.min(limits.maxAiCars, MAX_CARS - lobby.players.length));
}

/** The host changed track, laps, AI cars or skill; out-of-range values are clamped. */
export function withRules(lobby: Lobby, rules: RaceRules, limits: LobbyLimits): Lobby {
  const clamp = (v: number, min: number, max: number): number => Math.min(Math.max(Math.round(v), min), max);
  return {
    ...lobby,
    track: clamp(rules.track, 0, limits.tracks - 1),
    laps: clamp(rules.laps, 1, limits.maxLaps),
    aiCars: clamp(rules.aiCars, 0, maxAiCars(lobby, limits)),
    difficulty: DIFFICULTIES.includes(rules.difficulty) ? rules.difficulty : 'normal',
  };
}

/**
 * The car nearest to `wanted` going in `delta`'s direction (+1 or -1, wrapping round) that no
 * other player has; `wanted` itself when it is free.
 */
export function freeCar(lobby: Lobby, playerId: string | null, wanted: number, delta: number, cars: number): number {
  const taken = new Set(lobby.players.filter((p) => p.id !== playerId).map((p) => p.car));
  const step = delta < 0 ? -1 : 1;
  for (let i = 0, car = wrap(wanted, cars); i < cars; i++, car = wrap(car + step, cars)) {
    if (!taken.has(car)) return car;
  }
  return wrap(wanted, cars); // can't happen with fewer players than cars
}

/** Adds a guest; the reason as a string when it can't join. */
export function addPlayer(lobby: Lobby, id: string, name: string, car: number, cls: CarClassId, limits: LobbyLimits): Lobby | string {
  if (lobby.players.length >= MAX_HUMANS) return `The race is full (${MAX_HUMANS} players)`;
  const player: LobbyPlayer = {
    id, name: cleanName(name) || `Player ${lobby.players.length + 1}`, car: freeCar(lobby, null, car, 1, limits.cars), carClass: carClass(cls).id, connected: true,
  };
  const joined = { ...lobby, players: [...lobby.players, player] };
  return withRules(joined, joined, limits); // fewer AI cars may fit now
}

export function removePlayer(lobby: Lobby, id: string): Lobby {
  return id === HOST_ID ? lobby : { ...lobby, players: lobby.players.filter((p) => p.id !== id) };
}

/** A player asks for a car (stepping in `delta`'s direction); gets the nearest free one. */
export function setCar(lobby: Lobby, id: string, wanted: number, delta: number, limits: LobbyLimits): Lobby {
  const car = freeCar(lobby, id, wanted, delta, limits.cars);
  return { ...lobby, players: lobby.players.map((p) => (p.id === id ? { ...p, car } : p)) };
}

/** A player picks how its car is built; anything unknown is the all-rounder. */
export function setCarClass(lobby: Lobby, id: string, cls: CarClassId): Lobby {
  return { ...lobby, players: lobby.players.map((p) => (p.id === id ? { ...p, carClass: carClass(cls).id } : p)) };
}

export function setName(lobby: Lobby, id: string, name: string): Lobby {
  const clean = cleanName(name);
  return { ...lobby, players: lobby.players.map((p) => (p.id === id && clean ? { ...p, name: clean } : p)) };
}

export function setConnected(lobby: Lobby, id: string, connected: boolean): Lobby {
  return { ...lobby, players: lobby.players.map((p) => (p.id === id ? { ...p, connected } : p)) };
}

/** The race to start: the players connected right now, with the lobby's seed. */
export function raceSetup(lobby: Lobby): RaceSetup {
  const players = lobby.players.filter((p) => p.connected).map(({ id, name, car, carClass }) => ({ id, name, car, carClass }));
  const { track, laps, aiCars, difficulty, seed } = lobby;
  return { track, laps, aiCars, difficulty, seed, players };
}

/** The id of the single player in a race on one device. */
export const SOLO_ID = 'player1';

/** A race on this device alone, from the menu's choices. */
export function soloSetup(rules: RaceRules, name: string, car: number, cls: CarClassId, seed: number): RaceSetup {
  const { track, laps, aiCars, difficulty } = rules;
  return { track, laps, aiCars, difficulty, seed, players: [{ id: SOLO_ID, name: cleanName(name) || 'You', car, carClass: carClass(cls).id }] };
}

/**
 * The grid, front to back, as car ids: the AI cars first (so the humans have something to bump
 * into), then the humans in lobby order. `aiIds` lists the available AI ids in order.
 */
export function gridIds(setup: RaceSetup, aiIds: readonly string[]): string[] {
  return [...aiIds.slice(0, setup.aiCars), ...setup.players.map((p) => p.id)];
}

/** A name as typed, trimmed to something showable. */
export function cleanName(name: string): string {
  return name.replace(/[\u0000-\u001f]/g, '').trim().slice(0, MAX_NAME);
}

// --- Messages on the reliable channel ---

/** Guest → host. */
export type GuestMessage =
  | { type: 'hello'; build: string; name: string; car: number; carClass: CarClassId }
  | { type: 'car'; car: number; delta: number }
  | { type: 'class'; carClass: CarClassId }
  | { type: 'name'; name: string }
  | { type: 'bye' };

/** Host → guest. */
export type HostMessage =
  | { type: 'welcome'; id: string }
  | { type: 'refused'; reason: string }
  | { type: 'lobby'; lobby: Lobby }
  | { type: 'start'; setup: RaceSetup }
  /** The host went back to the menu: the race is off. */
  | { type: 'menu' }
  | { type: 'bye' };

/** A guest's message, or null if it isn't a valid one (peers are not trusted blindly). */
export function parseGuestMessage(data: unknown): GuestMessage | null {
  const m = parseObject(data);
  if (!m) return null;
  const int = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
  switch (m.type) {
    case 'hello':
      return typeof m.build === 'string' && typeof m.name === 'string' && int(m.car)
        ? { type: 'hello', build: m.build, name: m.name, car: m.car, carClass: carClass(m.carClass).id }
        : null;
    case 'car':
      return int(m.car) && int(m.delta) ? { type: 'car', car: m.car, delta: m.delta } : null;
    case 'class':
      return CAR_CLASS_IDS.includes(m.carClass as CarClassId) ? { type: 'class', carClass: m.carClass as CarClassId } : null;
    case 'name':
      return typeof m.name === 'string' ? { type: 'name', name: m.name } : null;
    case 'bye':
      return { type: 'bye' };
    default:
      return null;
  }
}

/** A host's message, or null if it isn't one. The host is trusted to send well-formed data. */
export function parseHostMessage(data: unknown): HostMessage | null {
  const m = parseObject(data);
  if (!m) return null;
  switch (m.type) {
    case 'welcome':
      return typeof m.id === 'string' ? (m as HostMessage) : null;
    case 'refused':
      return typeof m.reason === 'string' ? (m as HostMessage) : null;
    case 'lobby':
      return typeof m.lobby === 'object' && m.lobby !== null ? (m as HostMessage) : null;
    case 'start':
      return typeof m.setup === 'object' && m.setup !== null ? (m as HostMessage) : null;
    case 'menu':
      return { type: 'menu' };
    case 'bye':
      return { type: 'bye' };
    default:
      return null;
  }
}

function parseObject(data: unknown): Record<string, unknown> | null {
  try {
    const m: unknown = typeof data === 'string' ? JSON.parse(data) : null;
    return typeof m === 'object' && m !== null ? (m as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const wrap = (v: number, n: number): number => ((v % n) + n) % n;
