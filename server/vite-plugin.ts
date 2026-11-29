import { randomInt } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { ROOM_LIMITS, Rooms, type Reply } from './rooms.ts';

/**
 * Answers `POST /signal.php` on the dev and preview servers like the real `public/signal.php`
 * does on the web server, so room codes work with `npm run dev:lan` too.
 */
export function roomServer(): Plugin {
  const rooms = new Rooms(randomInt);
  const handle = (req: IncomingMessage, res: ServerResponse, next: () => void): void => {
    if (req.method !== 'POST') return next();
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size <= ROOM_LIMITS.maxBody) chunks.push(chunk);
    });
    req.on('end', () => {
      let reply: Reply;
      if (size > ROOM_LIMITS.maxBody) reply = { status: 413, body: { error: 'Request too large' } };
      else {
        let request: unknown = null;
        try {
          request = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        } catch {
          // handled as a bad request
        }
        reply = rooms.handle(request, req.socket.remoteAddress ?? '', Date.now());
      }
      res.statusCode = reply.status;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify(reply.body));
    });
  };
  return {
    name: 'bumper-derby-rooms',
    configureServer: (server) => void server.middlewares.use('/signal.php', handle),
    configurePreviewServer: (server) => void server.middlewares.use('/signal.php', handle),
  };
}
