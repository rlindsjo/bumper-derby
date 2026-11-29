<?php
/**
 * Bumper Derby room codes: passes WebRTC offers and answers between a host and its guests,
 * so players can join by typing a six-letter code instead of scanning QR codes. Only these
 * short strings go through here; the race goes directly between the devices.
 *
 * Copied into dist/ by the build; needs nothing but PHP 7.4+ (no database, no config).
 * Rooms are small JSON files in a private temp directory, deleted after 10 idle minutes.
 * Same protocol and limits as server/rooms.ts (the dev server's copy, which the tests cover):
 * keep the two in step. The protocol is described in src/net/relay.ts.
 */

declare(strict_types=1);

const MAX_ROOMS = 50;
const MAX_ROOMS_PER_CLIENT = 3;
const MAX_BODY = 4096;
const MAX_SIGNAL = 2048;
const IDLE_SECONDS = 600;
const TAKEN_SECONDS = 20;
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_PATTERN = '/^[A-HJKMNP-Z2-9]{6}$/';
const NO_ROOM = 'No room with that code';

header('Content-Type: application/json');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function reply(int $status, array $body): void
{
    http_response_code($status);
    echo json_encode($body);
    exit;
}

function token(): string
{
    return bin2hex(random_bytes(16));
}

/** An offer or answer: printable ASCII, not too long; null otherwise. */
function signal($value): ?string
{
    return is_string($value) && strlen($value) <= MAX_SIGNAL && preg_match('/^[\x20-\x7e]+$/', $value) ? $value : null;
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    reply(405, ['error' => 'POST only']);
}
$raw = file_get_contents('php://input', false, null, 0, MAX_BODY + 1);
if (!is_string($raw) || strlen($raw) > MAX_BODY) {
    reply(413, ['error' => 'Request too large']);
}
$request = json_decode($raw, true);
if (!is_array($request) || !is_string($request['a'] ?? null)) {
    reply(400, ['error' => 'Bad request']);
}

// Outside the web root. BUMPER_DERBY_ROOMS is for the tests (php -S); php-fpm normally clears it.
$dir = getenv('BUMPER_DERBY_ROOMS') ?: sys_get_temp_dir() . '/bumper-derby-rooms';
if (!is_dir($dir) && !@mkdir($dir, 0700) && !is_dir($dir)) {
    reply(500, ['error' => 'Room codes are not available right now']);
}
// One request at a time: there are few, and it keeps the files consistent
$lock = fopen("$dir/.lock", 'c');
if ($lock === false || !flock($lock, LOCK_EX)) {
    reply(500, ['error' => 'Room codes are not available right now']);
}

$now = time();
/** @var array<string, array> $rooms open rooms by code (idle ones are deleted here) */
$rooms = [];
foreach (glob("$dir/*.json") ?: [] as $file) {
    $room = json_decode((string) file_get_contents($file), true);
    if (!is_array($room) || $now - (int) ($room['touched'] ?? 0) >= IDLE_SECONDS) {
        @unlink($file);
        continue;
    }
    $rooms[basename($file, '.json')] = $room;
}

function save(string $dir, string $code, array $room): void
{
    file_put_contents("$dir/$code.json", json_encode($room), LOCK_EX);
}

$a = $request['a'];
$code = $request['room'] ?? null;
$room = is_string($code) && preg_match(CODE_PATTERN, $code) && isset($rooms[$code]) ? $rooms[$code] : null;

if ($a === 'create') {
    if (count($rooms) >= MAX_ROOMS) {
        reply(503, ['error' => 'Too many races are being set up right now; try again in a few minutes']);
    }
    // Only a hash of the address is kept, for the per-network limit
    $client = hash('sha256', (string) ($_SERVER['REMOTE_ADDR'] ?? ''));
    $mine = 0;
    foreach ($rooms as $r) {
        if (($r['client'] ?? '') === $client) {
            $mine++;
        }
    }
    if ($mine >= MAX_ROOMS_PER_CLIENT) {
        reply(429, ['error' => 'Too many rooms open from this network; close one first']);
    }
    do {
        $code = '';
        for ($i = 0; $i < 6; $i++) {
            $code .= ALPHABET[random_int(0, strlen(ALPHABET) - 1)];
        }
    } while (isset($rooms[$code]));
    $key = token();
    save($dir, $code, [
        'key' => $key, 'client' => $client, 'touched' => $now,
        'offer' => null, 'ticket' => null, 'takenAt' => 0, 'answer' => null,
    ]);
    reply(200, ['room' => $code, 'key' => $key]);
}

if ($a === 'take') {
    if ($room === null) {
        reply(404, ['error' => NO_ROOM]);
    }
    if ($room['offer'] === null || $room['ticket'] !== null) {
        reply(200, ['state' => 'wait']);
    }
    $room['ticket'] = token();
    $room['takenAt'] = $now;
    save($dir, $code, $room);
    reply(200, ['state' => 'offer', 'offer' => $room['offer'], 'ticket' => $room['ticket']]);
}

if ($a === 'answer') {
    if ($room === null) {
        reply(404, ['error' => NO_ROOM]);
    }
    $signal = signal($request['signal'] ?? null);
    if ($signal === null) {
        reply(400, ['error' => 'Bad answer']);
    }
    $ticket = $request['ticket'] ?? null;
    if ($room['ticket'] === null || !is_string($ticket) || !hash_equals($room['ticket'], $ticket) || $room['answer'] !== null) {
        reply(409, ['error' => 'The host stopped waiting for this device; join again']);
    }
    $room['answer'] = $signal;
    save($dir, $code, $room);
    reply(200, ['ok' => true]);
}

if ($a === 'offer' || $a === 'poll' || $a === 'close') {
    $key = $request['key'] ?? null;
    if ($room === null || !is_string($key) || !hash_equals($room['key'], $key)) {
        reply(404, ['error' => NO_ROOM]); // a wrong key says no more than that
    }
    $room['touched'] = $now;
    if ($a === 'close') {
        @unlink("$dir/$code.json");
        reply(200, ['ok' => true]);
    }
    if ($a === 'offer') {
        $signal = signal($request['signal'] ?? null);
        if ($signal === null) {
            reply(400, ['error' => 'Bad offer']);
        }
        $room['offer'] = $signal;
        $room['ticket'] = null;
        $room['answer'] = null;
        save($dir, $code, $room);
        reply(200, ['ok' => true]);
    }
    if ($room['answer'] !== null) {
        $answer = $room['answer'];
        $room['offer'] = $room['ticket'] = $room['answer'] = null;
        save($dir, $code, $room);
        reply(200, ['state' => 'answer', 'answer' => $answer]);
    }
    if ($room['ticket'] !== null && $now - (int) $room['takenAt'] >= TAKEN_SECONDS) {
        $room['offer'] = $room['ticket'] = null;
        save($dir, $code, $room);
        reply(200, ['state' => 'expired']);
    }
    save($dir, $code, $room); // keeps it alive
    reply(200, ['state' => $room['offer'] === null ? 'none' : ($room['ticket'] === null ? 'waiting' : 'taken')]);
}

reply(400, ['error' => 'Bad request']);
