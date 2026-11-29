/**
 * Room codes: instead of swapping QR codes, the host opens a room on the game's own site
 * (`signal.php` next to index.html; the dev server has a twin in `server/rooms.ts`) and guests
 * type its six-letter code. The site only passes the WebRTC offer and answer along; the race
 * itself still goes directly between the devices, so they must be on the same network.
 *
 * The host keeps one offer up at a time. A guest takes it (getting a ticket), answers, and the
 * host picks the answer up by polling, then puts up a fresh offer for the next guest.
 */

/** Letters and digits that can't be mixed up (no 0/O, 1/I/L). */
export const ROOM_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;
/** How often the host checks for an answer and a waiting guest checks for an offer. */
export const POLL_MS = 1000;
/** While the lobby is full the host only keeps the room alive. */
const FULL_POLL_MS = 5000;
/** After a network error the host tries again this much later. */
const RETRY_MS = 3000;
/** How many times a guest asks before giving up (about a minute). */
const MAX_WAITS = 60;

/** A typed room code as the server knows it (upper case, no spaces or dashes), or null. */
export function parseRoomCode(text: string): string | null {
  const code = text.toUpperCase().replace(/[\s-]/g, '');
  return code.length === ROOM_CODE_LENGTH && [...code].every((c) => ROOM_ALPHABET.includes(c)) ? code : null;
}

/** For showing: `K7Q X2M`. */
export function formatRoomCode(code: string): string {
  return `${code.slice(0, 3)} ${code.slice(3)}`;
}

/** The fragment of a join link: `…/#join=K7QX2M`. */
const JOIN_PARAM = 'join';

/**
 * A link that opens the game at `page` and joins room `code`, for the host's QR code (a phone's
 * own camera app opens it; the game's scanner reads it too). A fragment, so the server sees the
 * same page request as always.
 */
export function joinLink(page: string, code: string): string {
  const url = new URL(page);
  url.hash = `${JOIN_PARAM}=${code}`;
  return url.href;
}

/** The room in a join link, or in a typed code; null for anything else (such as a QR signal). */
export function roomFromText(text: string): string | null {
  const trimmed = text.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return parseRoomCode(trimmed);
  }
  const code = new URLSearchParams(url.hash.slice(1)).get(JOIN_PARAM);
  return code === null ? null : parseRoomCode(code);
}

export type RelayRequest =
  | { a: 'create' }
  | { a: 'offer'; room: string; key: string; signal: string }
  | { a: 'poll'; room: string; key: string }
  | { a: 'take'; room: string }
  | { a: 'answer'; room: string; ticket: string; signal: string }
  | { a: 'close'; room: string; key: string };

export interface RelayReplies {
  create: { room: string; key: string };
  offer: { ok: true };
  /** `none`: no offer up; `waiting`: up, untaken; `taken`: a guest is answering; `expired`: it never did. */
  poll: { state: 'none' | 'waiting' | 'taken' | 'expired' } | { state: 'answer'; answer: string };
  take: { state: 'wait' } | { state: 'offer'; offer: string; ticket: string };
  answer: { ok: true };
  close: { ok: true };
}

export type Post = <A extends RelayRequest['a']>(request: Extract<RelayRequest, { a: A }>) => Promise<RelayReplies[A]>;

/** The server said no (`status` 404: no such room) or couldn't be reached (`status` 0). */
export class RelayError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** Talks to the room server at `url` (a site without one just means no room codes). */
export function relayAt(url: string, fetcher: typeof fetch = fetch): Post {
  return async <A extends RelayRequest['a']>(request: Extract<RelayRequest, { a: A }>): Promise<RelayReplies[A]> => {
    let response: Response;
    try {
      response = await fetcher(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
        cache: 'no-store',
        keepalive: request.a === 'close', // also when the page is going away
      });
    } catch {
      throw new RelayError('Could not reach the game site for room codes', 0);
    }
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      // not a room server (e.g. a static host): handled below
    }
    if (!body || typeof body !== 'object') throw new RelayError('Room codes are not available on this site', response.status);
    if ('error' in body) throw new RelayError(String(body.error), response.status);
    if (!response.ok) throw new RelayError(`Room server error ${response.status}`, response.status);
    return body as RelayReplies[A];
  };
}

/** The host's half of adding a guest (as `HostRoom.invite` makes them). */
export interface HostInvite {
  code: string;
  /** Hands over the guest's answer; resolves once connected (may never, so it isn't awaited). */
  accept(answer: string): Promise<void>;
  cancel(): void;
}

export interface RoomHostOptions {
  post: Post;
  invite: () => Promise<HostInvite>;
  /** False while the lobby is full: the room stays open but offers no place. */
  hasSeat: () => boolean;
  /** The room is gone on the server (expired or closed): no more room code. */
  onlost?: () => void;
  sleep?: (ms: number) => Promise<void>;
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** An open room: keeps an offer up for the next guest until stopped. */
export class RoomHost {
  /** Resolves when the room has stopped (by `stop` or lost). */
  readonly done: Promise<void>;
  private stopped = false;
  private current: HostInvite | null = null;
  private readonly sleep: (ms: number) => Promise<void>;

  private constructor(readonly room: string, private readonly key: string, private readonly opts: RoomHostOptions) {
    this.sleep = opts.sleep ?? wait;
    this.done = this.run();
  }

  /** Opens a room; throws a RelayError if the site has no room server or says no. */
  static async open(opts: RoomHostOptions): Promise<RoomHost> {
    const { room, key } = await opts.post({ a: 'create' });
    return new RoomHost(room, key, opts);
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.drop();
    this.opts.post({ a: 'close', room: this.room, key: this.key }).catch(() => undefined); // it expires anyway
  }

  private async run(): Promise<void> {
    while (!this.stopped) {
      try {
        await this.round();
      } catch (e) {
        this.drop();
        if (this.stopped) break;
        if (e instanceof RelayError && e.status === 404) {
          this.stopped = true;
          this.opts.onlost?.();
          break;
        }
        await this.sleep(RETRY_MS); // a network hiccup: the room is still there
      }
    }
  }

  /** Puts up one offer and waits until a guest has answered it (or it went stale). */
  private async round(): Promise<void> {
    const { post } = this.opts;
    if (!this.opts.hasSeat()) {
      await post({ a: 'poll', room: this.room, key: this.key });
      await this.sleep(FULL_POLL_MS);
      return;
    }
    const invite = await this.opts.invite();
    this.current = invite;
    if (this.stopped) return this.drop();
    await post({ a: 'offer', room: this.room, key: this.key, signal: invite.code });
    for (;;) {
      await this.sleep(POLL_MS);
      if (this.stopped) return;
      const reply = await post({ a: 'poll', room: this.room, key: this.key });
      if (reply.state === 'answer') {
        this.current = null;
        invite.accept(reply.answer).catch(() => invite.cancel()); // not an answer that fits: drop it
        return;
      }
      // A guest took it and never answered, or the lobby filled up meanwhile (by QR code)
      if (reply.state === 'expired' || reply.state === 'none' || !this.opts.hasSeat()) return this.drop();
    }
  }

  private drop(): void {
    this.current?.cancel();
    this.current = null;
  }
}

export interface JoinRoomOptions {
  post: Post;
  /** Takes the host's offer and returns this device's answer (`GuestRoom.join`). */
  answer: (offer: string) => Promise<string>;
  /** The player gave up (Cancel): stop asking. */
  cancelled: () => boolean;
  /** Called once if the host has no offer up yet (busy with another guest, or full). */
  onwait?: () => void;
  sleep?: (ms: number) => Promise<void>;
  maxWaits?: number;
}

/** Guest: gets the host's offer from the room and gives it the answer. Resolves once the answer is in. */
export async function joinRoom(room: string, opts: JoinRoomOptions): Promise<void> {
  const sleep = opts.sleep ?? wait;
  const maxWaits = opts.maxWaits ?? MAX_WAITS;
  for (let waits = 0; ; waits++) {
    if (opts.cancelled()) return;
    const reply = await opts.post({ a: 'take', room });
    if (reply.state === 'offer') {
      const answer = await opts.answer(reply.offer);
      if (opts.cancelled()) return;
      await opts.post({ a: 'answer', room, ticket: reply.ticket, signal: answer });
      return;
    }
    if (waits === 0) opts.onwait?.();
    if (waits >= maxWaits) throw new RelayError('The host has no free place right now', 409);
    await sleep(POLL_MS);
  }
}
