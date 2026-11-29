import {
  addPlayer, newLobby, parseGuestMessage, parseHostMessage, raceSetup, removePlayer, setCar, setCarClass, setConnected, setName,
  withRules, type GuestMessage, type HostMessage, type Lobby, type LobbyLimits, type RaceRules, type RaceSetup,
} from './lobby';
import { decode, encode, type InputMessage, type NetMessage, type SnapshotMessage } from './protocol';
import { Peer } from './webrtc';
import type { CarClassId } from '../sim/spec';

/**
 * The lobby over the network: the host keeps one Peer per guest and the authoritative Lobby,
 * guests ask for changes and mirror it. All lobby messages go over the reliable channel.
 */

/** The host's half of adding a guest: show `code`, then hand over the guest's answer. */
export interface Invite {
  code: string;
  /** Resolves once the connection is open (the guest then says hello and appears in the lobby). */
  accept(answer: string): Promise<void>;
  cancel(): void;
}

export class HostRoom {
  lobby: Lobby;
  /** Called on every lobby change (also those the host makes). */
  onlobby: ((lobby: Lobby) => void) | null = null;
  /** A guest's race message (inputs), already checked to be for its own car. */
  onrace: ((message: NetMessage) => void) | null = null;
  private readonly peers = new Map<string, Peer>();
  /** Invites given out and not yet connected (a QR code and a room code may be up at once). */
  private readonly pending = new Set<Peer>();
  private nextId = 2;

  /** `seed`: of the first race. */
  constructor(rules: RaceRules, name: string, car: number, cls: CarClassId, private readonly limits: LobbyLimits, seed: number) {
    this.lobby = newLobby(rules, name, car, cls, limits, seed);
  }

  /** The connected guests' peers by car id (for the race, step 4). */
  get guests(): ReadonlyMap<string, Peer> {
    return this.peers;
  }

  async invite(): Promise<Invite> {
    const peer = new Peer();
    this.pending.add(peer);
    peer.onclose = () => this.pending.delete(peer); // failed before it was admitted
    let code: string;
    try {
      code = await peer.offer();
    } catch (e) {
      peer.close();
      throw e;
    }
    return {
      code,
      accept: async (answer) => {
        await peer.accept(answer);
        await peer.opened;
        if (!this.pending.delete(peer)) return; // cancelled meanwhile
        this.admit(peer);
      },
      cancel: () => {
        if (this.pending.delete(peer)) peer.close();
      },
    };
  }

  /** The host changed the race rules in its menu; returns them as clamped. */
  setRules(rules: RaceRules): RaceRules {
    this.update(withRules(this.lobby, rules, this.limits));
    return this.lobby;
  }

  /** The host picked a car (stepping by `delta`); returns the free car it got. */
  setCar(car: number, delta: number): number {
    this.update(setCar(this.lobby, this.lobby.players[0]!.id, car, delta, this.limits));
    return this.lobby.players[0]!.car;
  }

  /** The host picked how its car is built. */
  setCarClass(cls: CarClassId): void {
    this.update(setCarClass(this.lobby, this.lobby.players[0]!.id, cls));
  }

  setName(name: string): void {
    this.update(setName(this.lobby, this.lobby.players[0]!.id, name));
  }

  /**
   * Starts a race for everyone connected, with the lobby's seed; `nextSeed` is for the race
   * after. Returns the setup to start locally too.
   */
  start(nextSeed: number): RaceSetup {
    const setup = raceSetup(this.lobby);
    for (const peer of this.peers.values()) send(peer, { type: 'start', setup });
    this.update({ ...this.lobby, seed: nextSeed >>> 0 });
    return setup;
  }

  /** Sends a race message to every guest, on the fast channel. */
  sendRace(message: SnapshotMessage): void {
    const data = encode(message);
    for (const peer of this.peers.values()) if (peer.fast.readyState === 'open') peer.fast.send(data);
  }

  /** The host went back to the menu: the guests' race is off too. */
  toMenu(): void {
    for (const peer of this.peers.values()) send(peer, { type: 'menu' });
  }

  close(): void {
    for (const peer of [...this.pending]) peer.close();
    for (const peer of this.peers.values()) {
      send(peer, { type: 'bye' });
      peer.onclose = null;
      peer.close();
    }
    this.peers.clear();
  }

  private admit(peer: Peer): void {
    let id: string | null = null;
    peer.reliable.onmessage = (e: MessageEvent) => {
      const m = parseGuestMessage(e.data);
      if (m) id = this.handle(peer, id, m);
    };
    peer.fast.onmessage = (e: MessageEvent) => {
      const m = raceMessage(e.data);
      if (id && m?.type === 'input' && m.car === id) this.onrace?.(m); // a guest only drives its own car
    };
    peer.onstate = (state) => {
      if (id && (state === 'disconnected' || state === 'connected')) {
        this.update(setConnected(this.lobby, id, state === 'connected'));
      }
    };
    peer.onclose = () => {
      if (!id) return;
      this.peers.delete(id);
      this.update(removePlayer(this.lobby, id));
    };
  }

  /** Handles a guest's message; returns its car id (null until it has said hello). */
  private handle(peer: Peer, id: string | null, m: GuestMessage): string | null {
    if (m.type === 'bye') {
      peer.close();
      return id;
    }
    if (m.type === 'hello') {
      if (id) return id;
      const refuse = (reason: string): null => {
        send(peer, { type: 'refused', reason });
        setTimeout(() => peer.close(), 500); // give the message time to arrive
        return null;
      };
      if (m.build !== __BUILD_ID__) return refuse('The host runs a different version of the game: reload the page on both devices');
      const newId = `p${this.nextId}`;
      const joined = addPlayer(this.lobby, newId, m.name, m.car, m.carClass, this.limits);
      if (typeof joined === 'string') return refuse(joined);
      this.nextId++;
      this.peers.set(newId, peer);
      send(peer, { type: 'welcome', id: newId });
      this.update(joined);
      return newId;
    }
    if (!id) return null;
    if (m.type === 'car') this.update(setCar(this.lobby, id, m.car, m.delta, this.limits));
    if (m.type === 'class') this.update(setCarClass(this.lobby, id, m.carClass));
    if (m.type === 'name') this.update(setName(this.lobby, id, m.name));
    return id;
  }

  private update(lobby: Lobby): void {
    this.lobby = lobby;
    this.onlobby?.(lobby);
    for (const peer of this.peers.values()) send(peer, { type: 'lobby', lobby });
  }
}

const UNREACHABLE = 'Could not reach the host: are both devices on the same Wi-Fi?';

export class GuestRoom {
  readonly peer = new Peer();
  lobby: Lobby | null = null;
  /** This device's car id, from the host's welcome. */
  id: string | null = null;
  onlobby: ((lobby: Lobby) => void) | null = null;
  onstart: ((setup: RaceSetup) => void) | null = null;
  /** The host went back to the menu. */
  onmenu: (() => void) | null = null;
  /** A race message from the host (snapshots). */
  onrace: ((message: NetMessage) => void) | null = null;
  /** Called once when the room is gone, with the reason to show. */
  onclose: ((reason: string) => void) | null = null;
  private reason = UNREACHABLE;

  /** Takes the host's code and returns the answer code to show it; says hello once connected. */
  async join(offer: string, name: string, car: number, cls: CarClassId): Promise<string> {
    this.peer.reliable.onmessage = (e: MessageEvent) => {
      const m = parseHostMessage(e.data);
      if (m) this.handle(m);
    };
    this.peer.fast.onmessage = (e: MessageEvent) => {
      const m = raceMessage(e.data);
      if (m) this.onrace?.(m);
    };
    this.peer.onclose = () => this.onclose?.(this.reason);
    const answer = await this.peer.answer(offer);
    void this.peer.opened.then(() => {
      if (this.reason === UNREACHABLE) this.reason = 'Lost the connection to the host';
      this.send({ type: 'hello', build: __BUILD_ID__, name, car, carClass: cls });
    });
    return answer;
  }

  /** Asks the host for a car (stepping by `delta` past taken ones). */
  pickCar(car: number, delta: number): void {
    this.send({ type: 'car', car, delta });
  }

  /** Tells the host how this player's car is built. */
  pickCarClass(cls: CarClassId): void {
    this.send({ type: 'class', carClass: cls });
  }

  setName(name: string): void {
    this.send({ type: 'name', name });
  }

  /** Sends the race inputs to the host, on the fast channel. */
  sendRace(message: InputMessage): void {
    if (this.peer.fast.readyState === 'open') this.peer.fast.send(encode(message));
  }

  leave(reason = 'You left'): void {
    this.reason = reason;
    this.send({ type: 'bye' });
    this.peer.close();
  }

  private handle(m: HostMessage): void {
    switch (m.type) {
      case 'welcome':
        this.id = m.id;
        break;
      case 'refused':
        this.leave(m.reason);
        break;
      case 'lobby':
        this.lobby = m.lobby;
        this.onlobby?.(m.lobby);
        break;
      case 'start':
        this.onstart?.(m.setup);
        break;
      case 'menu':
        this.onmenu?.();
        break;
      case 'bye':
        this.reason = 'The host left';
        this.peer.close();
        break;
    }
  }

  private send(m: GuestMessage): void {
    send(this.peer, m);
  }
}

/** A race message from the fast channel, or null if it isn't one. */
function raceMessage(data: unknown): NetMessage | null {
  try {
    return typeof data === 'string' ? decode(data) : null;
  } catch {
    return null;
  }
}

/** Sends on the reliable channel if it is open (dropped otherwise: the peer is going away). */
function send(peer: Peer, m: HostMessage | GuestMessage): void {
  if (peer.reliable.readyState === 'open') peer.reliable.send(JSON.stringify(m));
}
