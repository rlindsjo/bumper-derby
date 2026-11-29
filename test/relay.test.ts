import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { NO_ROOM, ROOM_LIMITS, Rooms, STALE_ANSWER, type Reply } from '../server/rooms';
import {
  formatRoomCode, joinLink, joinRoom, parseRoomCode, RelayError, relayAt, roomFromText, RoomHost, type HostInvite, type Post, type RelayRequest,
} from '../src/net/relay';

describe('room codes', () => {
  it('reads what people type', () => {
    expect(parseRoomCode('k7q x2m')).toBe('K7QX2M');
    expect(parseRoomCode(' K7Q-X2M ')).toBe('K7QX2M');
    expect(parseRoomCode('K7QX2')).toBeNull();
    expect(parseRoomCode('K7QX2MM')).toBeNull();
    expect(parseRoomCode('K0QX2M')).toBeNull(); // no 0/O, 1/I/L to mix up
    expect(parseRoomCode('BD1|O|abc')).toBeNull(); // a QR signal
  });
  it('shows them in two halves', () => {
    expect(formatRoomCode('K7QX2M')).toBe('K7Q X2M');
  });
  it('make join links that lead back to the room', () => {
    const link = joinLink('https://example.net/derby/?v=2#old', 'K7QX2M');
    expect(link).toBe('https://example.net/derby/?v=2#join=K7QX2M');
    expect(roomFromText(link)).toBe('K7QX2M');
    expect(roomFromText(` ${joinLink('http://192.168.1.5:5173/', 'K7QX2M')}\n`)).toBe('K7QX2M');
  });
  it('read a room from a link or a typed code, nothing else', () => {
    expect(roomFromText('k7q x2m')).toBe('K7QX2M');
    expect(roomFromText('https://example.net/#join=k7q-x2m')).toBe('K7QX2M');
    expect(roomFromText('https://example.net/')).toBeNull();
    expect(roomFromText('https://example.net/#join=nope')).toBeNull();
    expect(roomFromText('BD1|O|abc')).toBeNull();
  });
});

/** Something that answers room requests: the dev server's logic in-process, or signal.php. */
interface Server {
  send(request: unknown, client?: string): Promise<Reply>;
}

/** The dev server's Rooms with a clock the test moves. */
function memoryServer(limits = ROOM_LIMITS): Server & { now: number } {
  let seed = 1;
  const rooms = new Rooms((n) => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return seed % n;
  }, limits);
  const server = {
    now: 1_000_000,
    send: async (request: unknown, client = 'a') => rooms.handle(request, client, server.now),
  };
  return server;
}

const OFFER = 'BD1|O|ufrag|pwd|fp|192.168.1.2:5000';
const ANSWER = 'BD1|A|ufrag|pwd|fp|192.168.1.3:5001';

/** The protocol both servers must follow (no clock or address tricks, so PHP can run it too). */
function contract(name: string, server: () => Server, cleanup: () => Promise<void> = async () => undefined): void {
  describe(name, () => {
    afterEach(cleanup);
    const create = async (): Promise<{ room: string; key: string }> => {
      const r = await server().send({ a: 'create' });
      expect(r.status).toBe(200);
      return r.body as { room: string; key: string };
    };

    it('passes an offer to a guest and its answer back', async () => {
      const s = server();
      const { room, key } = await create();
      expect(parseRoomCode(room)).toBe(room);
      expect((await s.send({ a: 'poll', room, key })).body).toEqual({ state: 'none' });
      expect((await s.send({ a: 'take', room })).body).toEqual({ state: 'wait' });
      expect((await s.send({ a: 'offer', room, key, signal: OFFER })).body).toEqual({ ok: true });
      expect((await s.send({ a: 'poll', room, key })).body).toEqual({ state: 'waiting' });
      const taken = (await s.send({ a: 'take', room })).body as { state: string; offer: string; ticket: string };
      expect(taken.state).toBe('offer');
      expect(taken.offer).toBe(OFFER);
      expect((await s.send({ a: 'take', room })).body).toEqual({ state: 'wait' }); // one guest per offer
      expect((await s.send({ a: 'poll', room, key })).body).toEqual({ state: 'taken' });
      expect((await s.send({ a: 'answer', room, ticket: taken.ticket, signal: ANSWER })).body).toEqual({ ok: true });
      expect((await s.send({ a: 'poll', room, key })).body).toEqual({ state: 'answer', answer: ANSWER });
      expect((await s.send({ a: 'poll', room, key })).body).toEqual({ state: 'none' }); // handed over once
    });

    it('refuses answers without the current ticket', async () => {
      const s = server();
      const { room, key } = await create();
      await s.send({ a: 'offer', room, key, signal: OFFER });
      const { ticket } = (await s.send({ a: 'take', room })).body as { ticket: string };
      expect((await s.send({ a: 'answer', room, ticket: 'nope', signal: ANSWER })).status).toBe(409);
      await s.send({ a: 'offer', room, key, signal: OFFER }); // the host gave up on that guest
      expect(await s.send({ a: 'answer', room, ticket, signal: ANSWER })).toEqual({ status: 409, body: { error: STALE_ANSWER } });
    });

    it('only lets the host with its key change the room', async () => {
      const s = server();
      const { room } = await create();
      for (const a of ['offer', 'poll', 'close']) {
        expect(await s.send({ a, room, key: 'guess', signal: OFFER })).toEqual({ status: 404, body: { error: NO_ROOM } });
      }
    });

    it('says when there is no such room', async () => {
      const s = server();
      expect((await s.send({ a: 'take', room: 'ABCDEF' })).status).toBe(404);
      expect((await s.send({ a: 'take', room: '../etc' })).status).toBe(404);
      expect((await s.send({ a: 'take', room: 42 })).status).toBe(404);
    });

    it('closes rooms', async () => {
      const s = server();
      const { room, key } = await create();
      expect((await s.send({ a: 'close', room, key })).status).toBe(200);
      expect((await s.send({ a: 'take', room })).status).toBe(404);
    });

    it('refuses bad requests and signals', async () => {
      const s = server();
      const { room, key } = await create();
      expect((await s.send(null)).status).toBe(400);
      expect((await s.send({ a: 'nope' })).status).toBe(400);
      expect((await s.send({ a: 'offer', room, key, signal: 'x'.repeat(ROOM_LIMITS.maxSignal + 1) })).status).toBe(400);
      expect((await s.send({ a: 'offer', room, key, signal: 'line\nbreak' })).status).toBe(400);
      expect((await s.send({ a: 'offer', room, key, signal: 42 })).status).toBe(400);
    });

    it('limits the rooms one network can open', async () => {
      const s = server();
      for (let i = 0; i < ROOM_LIMITS.maxRoomsPerClient; i++) await create();
      expect((await s.send({ a: 'create' })).status).toBe(429);
    });
  });
}

{
  let s = memoryServer();
  contract('room server (dev)', () => s, async () => void (s = memoryServer()));
}

describe('room server (dev) over time', () => {
  it('forgets rooms the host stopped polling', async () => {
    const s = memoryServer();
    const { room, key } = (await s.send({ a: 'create' })).body as { room: string; key: string };
    s.now += ROOM_LIMITS.idleMs - 1;
    expect((await s.send({ a: 'poll', room, key })).status).toBe(200); // keeps it alive
    s.now += ROOM_LIMITS.idleMs - 1;
    expect((await s.send({ a: 'take', room })).status).toBe(200);
    s.now += ROOM_LIMITS.idleMs;
    expect((await s.send({ a: 'take', room })).status).toBe(404);
  });

  it('drops an offer a guest took and never answered', async () => {
    const s = memoryServer();
    const { room, key } = (await s.send({ a: 'create' })).body as { room: string; key: string };
    await s.send({ a: 'offer', room, key, signal: OFFER });
    const { ticket } = (await s.send({ a: 'take', room })).body as { ticket: string };
    s.now += ROOM_LIMITS.takenMs;
    expect((await s.send({ a: 'poll', room, key })).body).toEqual({ state: 'expired' });
    expect((await s.send({ a: 'answer', room, ticket, signal: ANSWER })).status).toBe(409);
  });

  it('has room for a limited number of rooms over everyone', async () => {
    const s = memoryServer({ ...ROOM_LIMITS, maxRooms: 3 });
    for (const client of ['a', 'b', 'c']) expect((await s.send({ a: 'create' }, client)).status).toBe(200);
    expect((await s.send({ a: 'create' }, 'd')).status).toBe(503);
  });
});

// --- The real signal.php, when PHP is installed (`php -S` serving public/) ---

const hasPhp = spawnSync('php', ['-v']).status === 0;
describe.skipIf(!hasPhp)('room server (signal.php)', () => {
  const port = 18_000 + Math.floor(Math.random() * 1000);
  const url = `http://127.0.0.1:${port}/signal.php`;
  const dir = mkdtempSync(join(tmpdir(), 'bd-rooms-'));
  let php: ChildProcess;
  const open: { room: string; key: string }[] = [];
  const php_ = {
    send: async (request: unknown): Promise<Reply> => {
      const r = await fetch(url, { method: 'POST', body: JSON.stringify(request) });
      const body = (await r.json()) as object;
      if ((request as RelayRequest | null)?.a === 'create' && r.ok) open.push(body as { room: string; key: string });
      return { status: r.status, body };
    },
  };
  beforeAll(async () => {
    php = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', 'public'], { env: { ...process.env, BUMPER_DERBY_ROOMS: dir }, stdio: 'ignore' });
    for (let i = 0; i < 50; i++) {
      try {
        await fetch(url, { method: 'POST' });
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
  });
  afterAll(() => {
    php?.kill();
    rmSync(dir, { recursive: true, force: true });
  });
  it('refuses requests that are not POSTs or too large', async () => {
    expect((await fetch(url)).status).toBe(405);
    expect((await fetch(url, { method: 'POST', body: 'x'.repeat(ROOM_LIMITS.maxBody + 1) })).status).toBe(413);
  });
  contract('protocol', () => php_, async () => {
    for (const { room, key } of open.splice(0)) await php_.send({ a: 'close', room, key });
  });
});

// --- The game's side: RoomHost and joinRoom over the dev server's logic ---

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** A Post that goes straight to `server`, throwing like `relayAt` does on errors. */
function postTo(server: Server, client = 'a'): Post {
  return (async (request: RelayRequest) => {
    const { status, body } = await server.send(request, client);
    if ('error' in body) throw new RelayError(String(body.error), status);
    return body;
  }) as Post;
}

/** A host whose invites are plain strings; records what happened to them. */
function fakeHost(server: Server, seats = { free: true }) {
  const log = { accepted: [] as string[], cancelled: [] as string[] };
  let n = 0;
  const invite = async (): Promise<HostInvite> => {
    const code = `${OFFER}${++n}`;
    return {
      code,
      accept: async (answer) => void log.accepted.push(`${code}=${answer}`),
      cancel: () => void log.cancelled.push(code),
    };
  };
  const opened = RoomHost.open({ post: postTo(server), invite, hasSeat: () => seats.free, sleep: tick });
  return { opened, log };
}

const until = async (done: () => boolean): Promise<void> => {
  for (let i = 0; i < 1000 && !done(); i++) await tick();
  expect(done()).toBe(true);
};

describe('joining by room code', () => {
  it('hands the host each guest’s answer to its own offer', async () => {
    const server = memoryServer();
    const { opened, log } = fakeHost(server);
    const host = await opened;
    const guest = (name: string) =>
      joinRoom(host.room, { post: postTo(server, name), answer: async (offer) => `${ANSWER}${name}<${offer.slice(-1)}`, cancelled: () => false, sleep: tick });
    await Promise.all([guest('x'), guest('y')]);
    await until(() => log.accepted.length === 2);
    // Each answer went back with the offer it was made for, and each guest got its own offer
    const pairs = log.accepted.map((a) => a.match(/(\d)=.*([xy])<(\d)$/)!.slice(1));
    for (const [offer, , answeredTo] of pairs) expect(answeredTo).toBe(offer);
    expect(new Set(pairs.map((p) => p[0])).size).toBe(2);
    expect(new Set(pairs.map((p) => p[1])).size).toBe(2);
    host.stop();
    await host.done;
  });

  it('keeps guests waiting while the lobby is full', async () => {
    const server = memoryServer();
    const seats = { free: false };
    const { opened, log } = fakeHost(server, seats);
    const host = await opened;
    let waited = false;
    const joining = joinRoom(host.room, {
      post: postTo(server, 'x'), answer: async () => ANSWER, cancelled: () => false, sleep: tick, onwait: () => (waited = true),
    });
    await until(() => waited);
    seats.free = true;
    await joining;
    await until(() => log.accepted.length === 1);
    host.stop();
  });

  it('gives up waiting after a while', async () => {
    const server = memoryServer();
    const host = await fakeHost(server, { free: false }).opened;
    await expect(joinRoom(host.room, { post: postTo(server, 'x'), answer: async () => ANSWER, cancelled: () => false, sleep: tick, maxWaits: 3 }))
      .rejects.toThrow('no free place');
    host.stop();
  });

  it('says so for a wrong code, and once the host has left', async () => {
    const server = memoryServer();
    const join = (room: string) => joinRoom(room, { post: postTo(server, 'x'), answer: async () => ANSWER, cancelled: () => false, sleep: tick });
    await expect(join('ABCDEF')).rejects.toThrow(NO_ROOM);
    const host = await fakeHost(server).opened;
    host.stop();
    await host.done;
    await tick();
    await expect(join(host.room)).rejects.toThrow(NO_ROOM);
  });

  it('puts up a new offer when a guest took one and never answered', async () => {
    const server = memoryServer();
    const { opened, log } = fakeHost(server);
    const host = await opened;
    let took = false;
    const never = (): Promise<string> => {
      took = true;
      return new Promise(() => undefined);
    };
    void joinRoom(host.room, { post: postTo(server, 'x'), answer: never, cancelled: () => false, sleep: tick });
    await until(() => took);
    server.now += ROOM_LIMITS.takenMs;
    await until(() => log.cancelled.length === 1);
    await joinRoom(host.room, { post: postTo(server, 'y'), answer: async () => ANSWER, cancelled: () => false, sleep: tick });
    await until(() => log.accepted.length === 1);
    expect(log.accepted[0]).toBe(`${OFFER}2=${ANSWER}`);
    host.stop();
  });

  it('notices when the room is gone', async () => {
    const server = memoryServer();
    let lost = false;
    const host = await RoomHost.open({
      post: postTo(server), invite: async () => ({ code: OFFER, accept: async () => undefined, cancel: () => undefined }),
      hasSeat: () => true, sleep: tick, onlost: () => (lost = true),
    });
    server.now += ROOM_LIMITS.idleMs;
    await host.done;
    expect(lost).toBe(true);
  });
});

describe('relayAt', () => {
  const respond = (status: number, body: string): typeof fetch => (async () => new Response(body, { status })) as typeof fetch;
  it('returns the reply', async () => {
    expect(await relayAt('/s', respond(200, '{"room":"K7QX2M","key":"k"}'))({ a: 'create' })).toEqual({ room: 'K7QX2M', key: 'k' });
  });
  it('turns server errors into RelayErrors with the status', async () => {
    await expect(relayAt('/s', respond(404, `{"error":"${NO_ROOM}"}`))({ a: 'take', room: 'K7QX2M' })).rejects.toMatchObject({ status: 404, message: NO_ROOM });
  });
  it('tells a site without a room server apart', async () => {
    await expect(relayAt('/s', respond(200, '<?php echo 1;'))({ a: 'create' })).rejects.toThrow('not available');
    const offline = (async () => {
      throw new TypeError('fetch failed');
    }) as typeof fetch;
    await expect(relayAt('/s', offline)({ a: 'create' })).rejects.toMatchObject({ status: 0 });
  });
});
