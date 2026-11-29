# bumper-derby
Bumper Derby car game, running in the browser (TypeScript + Vite + Canvas 2D).

## Getting started
```sh
npm install
npm run dev        # dev server with hot reload, http://localhost:5173
npm run dev:lan    # same, reachable from phones/tablets on the local network
npm run dev:lan:https  # same over HTTPS (self-signed, accept the browser warning) – for tilt
npm run typecheck  # type check only
npm run build      # type check + production build into dist/
npm test           # run the tests once (npm run test:watch to keep running)
```

Tests (`test/`) run the simulation in Node with Vitest, using the real tile art for the
on/off-road masks: track parsing, centerline maths, physics (walls, bumps, determinism)
and the AI completing laps.

Drive with the arrow keys or WASD. Press G to toggle the debug overlay
(centerline, on/off-road marker).

On phones/tablets (`npm run dev:lan`, then open the printed Network URL): steer with the
buttons bottom-left, brake/gas bottom-right; the first tap goes fullscreen. The whole left
half of the screen steers and the right half is the pedals, so thumbs don't have to hit the
buttons exactly. Tilt steering (button top-right) needs HTTPS or localhost, so it is hidden
on the plain-HTTP LAN dev server; use `npm run dev:lan:https` to try it.

The build uses relative asset paths, so `dist/` can be served from any directory.

### Caching
There is no service worker, so a phone (a home-screen install too) only sees a new build if it
asks the server again. The build's `assets/` folder holds only files with a content hash in
their name, which can be cached for good; everything else (`index.html`, `art/`, icons,
manifest) keeps its name and must be checked each time (cheap: an unchanged file is a 304).
In the site's `server` block (adjust the path):

```nginx
location /path/to/game/ {
    add_header Cache-Control "no-cache";
}
location /path/to/game/assets/ {
    add_header Cache-Control "public, max-age=31536000, immutable";
}
```

An `add_header` in a `location` replaces all `add_header`s inherited from the `server` block
(HSTS, for instance), so repeat those inside if you have any. Check with:

```sh
curl -sI https://example.net/path/to/game/ | grep -i cache-control
```

iOS keeps a home-screen app alive in the background: swipe it away to make it load again.

## Multiplayer: room codes
To play together, one device picks Players → Host and the others pick Join. Guests either type
the host's six-letter room code or swap QR codes with it. Either way, the race itself goes
directly between the devices (WebRTC), so they must be on the same network.

Room codes need a small room server next to `index.html`, which only passes the connection
details along:
- **On the web server:** `public/signal.php` is copied into `dist/` by the build. It needs PHP
  7.4+ and nothing else: no database, no config. Rooms are small JSON files in a private
  directory under the system temp dir, deleted after 10 idle minutes.
- **With `npm run dev` / `preview`:** a twin of it in the Vite server (`server/`) does the same in memory.

A site without the server just has no room codes, and QR codes still work. The script limits
itself to 50 open rooms, 3 per address and 4 KB per request. It is worth adding a per-address
request limit in nginx as well. Players in one race share a Wi-Fi and so one public address,
and each polls once a second while joining, hence the generous rate. The zone must be defined
in the `http` block; on Debian/Ubuntu a file of its own in `conf.d/` is the easy way (without
it nginx refuses to start with `zero size shared memory zone "bumper_rooms"`):

```sh
echo 'limit_req_zone $binary_remote_addr zone=bumper_rooms:1m rate=10r/s;' | sudo tee /etc/nginx/conf.d/bumper-derby.conf
```

and in the site's `server` block (adjust the path and the PHP-FPM socket to your setup):

```nginx
location = /path/to/game/signal.php {
    limit_req zone=bumper_rooms burst=20 nodelay;
    client_max_body_size 4k;
    include fastcgi_params;
    fastcgi_param SCRIPT_FILENAME $request_filename;
    fastcgi_pass unix:/run/php/php-fpm.sock;
}
```

Check with `sudo nginx -t` before reloading. Then this should answer `{"room":"…","key":"…"}`:

```sh
curl -s -X POST -d '{"a":"create"}' https://example.net/path/to/game/signal.php
```

The tests run `signal.php` too (with `php -S`) when PHP is installed, and skip it otherwise.

## Layout
- `src/sim/` – pure game simulation (no DOM). Fixed timestep, driven only by `DriverInput`s,
  so it can later run in lockstep across peers.
- `src/tracks/` – track layouts as ASCII art (format described in `src/sim/track.ts`).
- `src/input/` – turns keyboard, touch buttons and device tilt into `DriverInput`; mobile page setup.
- `src/render/` – sprite atlas, tile map, camera and HUD drawing.
- `src/main.ts` – game loop wiring it together.
- `public/art/` – sprite sheets (fixed names; `assets/` in `dist/` is only the hashed bundle).

## Tracks
One character per road cell; each cell is `ROAD_WIDTH` × `ROAD_WIDTH` tiles:
```
.#########......
.#.......#......
.#.......####...
.####>#######...
```
`#` is road, `> < ^ v` is the start/finish line in race direction, anything else is grass.
The road must be a single loop, with grass between parallel sections.

## Credits
Game art by [Kenney](https://www.kenney.nl) (Racing Pack, CC0).
