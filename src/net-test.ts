/**
 * Dev-only page (net-test.html, not part of the build) to check WebRTC + QR signalling between
 * real devices: host one or more guests, then watch round trips and loss on the fast channel.
 */
import { QrScanner, qrCanvas } from './net/qr';
import { Peer } from './net/webrtc';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const status = (text: string): void => void ($('status').textContent = text);
const error = (e: unknown): void => void ($('error').textContent = e instanceof Error ? e.message : e ? String(e) : '');

$('facts').textContent = [
  `secure context: ${window.isSecureContext ? 'yes' : 'NO (no camera; use https)'}`,
  `camera API: ${'mediaDevices' in navigator ? 'yes' : 'no'}`,
  `BarcodeDetector: ${'BarcodeDetector' in window ? 'yes' : 'no (jsQR)'}`,
].join(' · ');

const scanner = new QrScanner($<HTMLVideoElement>('video'));
let role: 'host' | 'guest' | null = null;
/** Host: the guest connection waiting for its answer code. Guest: the one connection. */
let waiting: Peer | null = null;
let peerCount = 0;

function showCode(code: string | null): void {
  $('qr').replaceChildren(...(code ? [qrCanvas(code)] : []));
  $<HTMLTextAreaElement>('mine').value = code ?? '';
  $('mine').hidden = !code;
}

function expectCode(on: boolean): void {
  $('scan').hidden = !on;
  $('pasteRow').hidden = !on;
}

async function scan(): Promise<void> {
  error(null);
  $('video').hidden = false;
  try {
    await scanner.start((text) => {
      if (!text.startsWith('BD')) return false;
      $('video').hidden = true;
      void handleCode(text);
      return true;
    });
  } catch (e) {
    $('video').hidden = true;
    error(e);
  }
}

async function handleCode(text: string): Promise<void> {
  error(null);
  try {
    if (role === 'guest' && !waiting) {
      const peer = new Peer();
      waiting = peer;
      status('Making an answer code…');
      showCode(await peer.answer(text));
      expectCode(false);
      status('Show this code to the host and let it scan it.');
      await peer.opened;
      showCode(null);
      status('Connected to the host.');
      track(peer, 'host');
    } else if (role === 'host' && waiting) {
      const peer = waiting;
      await peer.accept(text);
      status('Connecting…');
      await peer.opened;
      waiting = null;
      showCode(null);
      expectCode(false);
      $<HTMLButtonElement>('add').disabled = false;
      status('Guest connected. Add another one, or race.');
      track(peer, `guest ${++peerCount}`);
    }
  } catch (e) {
    if (role === 'guest') waiting = null;
    error(e);
  }
}

$('host').onclick = () => {
  role = 'host';
  $('host').hidden = $('join').hidden = true;
  $('add').hidden = false;
  status('Add a guest to show its code.');
};

$('add').onclick = async () => {
  error(null);
  $<HTMLButtonElement>('add').disabled = true;
  waiting?.close();
  waiting = new Peer();
  try {
    status('Making an offer code…');
    showCode(await waiting.offer());
    expectCode(true);
    status('Let the guest scan this, then scan the code it shows.');
  } catch (e) {
    error(e);
    $<HTMLButtonElement>('add').disabled = false;
  }
};

$('join').onclick = () => {
  role = 'guest';
  $('host').hidden = $('join').hidden = true;
  expectCode(true);
  status("Scan the host's code.");
};

$('scan').onclick = () => void scan();
$<HTMLInputElement>('paste').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const input = e.target as HTMLInputElement;
  const text = input.value.trim();
  input.value = '';
  if (text) void handleCode(text);
});

/** Pings over the fast channel every 200 ms; shows the round trip and how many pongs never came. */
function track(peer: Peer, name: string): void {
  $('peers').hidden = false;
  const row = document.createElement('tr');
  const cells = Array.from({ length: 5 }, () => document.createElement('td'));
  row.append(...cells);
  $('peers').querySelector('tbody')!.append(row);
  cells[0]!.textContent = name;

  let sent = 0;
  let received = 0;
  let rtt = 0;
  peer.fast.onmessage = (e: MessageEvent<string>) => {
    const m = JSON.parse(e.data) as { t: 'ping' | 'pong'; at: number };
    if (m.t === 'ping') peer.fast.send(JSON.stringify({ t: 'pong', at: m.at }));
    else {
      received++;
      const sample = performance.now() - m.at;
      rtt = rtt ? rtt * 0.9 + sample * 0.1 : sample;
    }
  };
  peer.reliable.onmessage = (e: MessageEvent<string>) => void (cells[4]!.textContent = e.data);
  peer.reliable.send(navigator.userAgent.replace(/^Mozilla\/5\.0 /, '').slice(0, 60));

  const timer = setInterval(() => {
    if (peer.fast.readyState !== 'open') return;
    peer.fast.send(JSON.stringify({ t: 'ping', at: performance.now() }));
    sent++;
    cells[1]!.textContent = peer.state;
    cells[2]!.textContent = `${rtt.toFixed(1)} ms (${((rtt / 1000) * 60).toFixed(1)} ticks)`;
    // The newest ping may still be under way
    cells[3]!.textContent = `${Math.max(sent - 1 - received, 0)} / ${sent}`;
  }, 200);
  peer.onclose = () => {
    clearInterval(timer);
    cells[1]!.textContent = 'closed';
  };
}
