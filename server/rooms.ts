import { parseRoomCode, ROOM_ALPHABET, ROOM_CODE_LENGTH } from '../src/net/relay.ts';

/**
 * The room server's logic, as the dev server runs it (`server/vite-plugin.ts`). The real one
 * is `public/signal.php`, which does the same with files; keep the two in step. The protocol
 * is described in `src/net/relay.ts`. Rooms live in memory and are forgotten when idle.
 */

export interface RoomLimits {
  /** Rooms open at once, over everyone. */
  maxRooms: number;
  /** Rooms open at once from one address. */
  maxRoomsPerClient: number;
  /** Largest request body in bytes (checked by the HTTP layer). */
  maxBody: number;
  /** Longest offer or answer string. */
  maxSignal: number;
  /** A room the host hasn't polled for this long is gone. */
  idleMs: number;
  /** A taken offer not answered within this is dropped (the host then puts up a new one). */
  takenMs: number;
}

export const ROOM_LIMITS: RoomLimits = {
  maxRooms: 50,
  maxRoomsPerClient: 3,
  maxBody: 4096,
  maxSignal: 2048,
  idleMs: 10 * 60_000,
  takenMs: 20_000,
};

export const NO_ROOM = 'No room with that code';
export const STALE_ANSWER = 'The host stopped waiting for this device; join again';

export interface Reply {
  status: number;
  body: object;
}

interface Room {
  key: string;
  client: string;
  touched: number;
  offer: string | null;
  ticket: string | null;
  takenAt: number;
  answer: string | null;
}

const ok = (body: object): Reply => ({ status: 200, body });
const fail = (status: number, error: string): Reply => ({ status, body: { error } });

export class Rooms {
  private readonly rooms = new Map<string, Room>();

  /** `random(n)` is a random integer in [0, n) (crypto quality: keys must not be guessable). */
  constructor(private readonly random: (n: number) => number, private readonly limits: RoomLimits = ROOM_LIMITS) {}

  /** Handles one request body (already JSON-parsed) from `client` (its address) at time `now` (ms). */
  handle(request: unknown, client: string, now: number): Reply {
    for (const [code, room] of this.rooms) if (now - room.touched >= this.limits.idleMs) this.rooms.delete(code);
    if (!request || typeof request !== 'object') return fail(400, 'Bad request');
    const r = request as Record<string, unknown>;
    switch (r.a) {
      case 'create': {
        if (this.rooms.size >= this.limits.maxRooms) return fail(503, 'Too many races are being set up right now; try again in a few minutes');
        const mine = [...this.rooms.values()].filter((room) => room.client === client).length;
        if (mine >= this.limits.maxRoomsPerClient) return fail(429, 'Too many rooms open from this network; close one first');
        let code: string;
        do code = this.code();
        while (this.rooms.has(code));
        const key = this.token();
        this.rooms.set(code, { key, client, touched: now, offer: null, ticket: null, takenAt: 0, answer: null });
        return ok({ room: code, key });
      }
      case 'take': {
        const room = this.find(r.room);
        if (!room) return fail(404, NO_ROOM);
        if (room.offer === null || room.ticket !== null) return ok({ state: 'wait' });
        room.ticket = this.token();
        room.takenAt = now;
        return ok({ state: 'offer', offer: room.offer, ticket: room.ticket });
      }
      case 'answer': {
        const room = this.find(r.room);
        if (!room) return fail(404, NO_ROOM);
        const signal = this.signal(r.signal);
        if (signal === null) return fail(400, 'Bad answer');
        if (room.ticket === null || r.ticket !== room.ticket || room.answer !== null) return fail(409, STALE_ANSWER);
        room.answer = signal;
        return ok({ ok: true });
      }
      case 'offer':
      case 'poll':
      case 'close': {
        const room = this.find(r.room);
        if (!room || r.key !== room.key) return fail(404, NO_ROOM); // a wrong key says no more than that
        room.touched = now;
        if (r.a === 'close') {
          this.rooms.delete(r.room as string);
          return ok({ ok: true });
        }
        if (r.a === 'offer') {
          const signal = this.signal(r.signal);
          if (signal === null) return fail(400, 'Bad offer');
          room.offer = signal;
          room.ticket = room.answer = null;
          return ok({ ok: true });
        }
        if (room.answer !== null) {
          const answer = room.answer;
          room.offer = room.ticket = room.answer = null;
          return ok({ state: 'answer', answer });
        }
        if (room.ticket !== null && now - room.takenAt >= this.limits.takenMs) {
          room.offer = room.ticket = null;
          return ok({ state: 'expired' });
        }
        return ok({ state: room.offer === null ? 'none' : room.ticket === null ? 'waiting' : 'taken' });
      }
      default:
        return fail(400, 'Bad request');
    }
  }

  private find(code: unknown): Room | undefined {
    return typeof code === 'string' && parseRoomCode(code) === code ? this.rooms.get(code) : undefined;
  }

  /** An offer or answer: printable ASCII, not too long. */
  private signal(value: unknown): string | null {
    return typeof value === 'string' && value.length <= this.limits.maxSignal && /^[\x20-\x7e]+$/.test(value) ? value : null;
  }

  private code(): string {
    let code = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) code += ROOM_ALPHABET[this.random(ROOM_ALPHABET.length)];
    return code;
  }

  private token(): string {
    let token = '';
    for (let i = 0; i < 32; i++) token += this.random(16).toString(16);
    return token;
  }
}
