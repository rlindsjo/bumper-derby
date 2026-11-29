/**
 * Compact signalling strings for QR codes (from the `jsr` prototype): a WebRTC offer or answer
 * for a data channel boils down to the ICE credentials, the DTLS fingerprint and the host
 * candidates; the rest of the SDP is rebuilt on the other side. LAN only (host candidates,
 * no STUN/TURN). Pure, so it is tested in Node.
 */

/** Bump when the race messages change, so mismatched builds refuse to connect. */
export const PROTOCOL_VERSION = 1;
const PREFIX = 'BD';

export interface SessionDescription {
  type: 'offer' | 'answer';
  sdp: string;
}

/** What a signalling string carries. */
export interface Signal {
  version: number;
  type: 'offer' | 'answer';
  ufrag: string;
  pwd: string;
  /** SHA-256 fingerprint as 32 bytes. */
  fingerprint: Uint8Array;
  /** Host candidates, `address:port` (IPv4 or an mDNS `.local` name). */
  candidates: string[];
}

export function encodeSignal(description: SessionDescription): string {
  return formatSignal(signalOf(description));
}

/** The parts of an SDP that matter; throws if one is missing. */
export function signalOf(description: SessionDescription): Signal {
  const { sdp } = description;
  const line = (name: string): string => {
    const m = sdp.match(new RegExp(`^a=${name}:([^\\r\\n]+)`, 'm'));
    if (!m) throw new Error(`SDP has no a=${name}`);
    return m[1]!.trim();
  };
  const fp = line('fingerprint').match(/^sha-256 ([0-9A-Fa-f:]+)$/);
  if (!fp) throw new Error('SDP has no SHA-256 fingerprint');
  const candidates: string[] = [];
  for (const m of sdp.matchAll(/^a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ host/gim)) {
    const address = m[1]!;
    if (!address.includes(':') && !candidates.includes(`${address}:${m[2]}`)) candidates.push(`${address}:${m[2]}`);
  }
  return {
    version: PROTOCOL_VERSION,
    type: description.type,
    ufrag: line('ice-ufrag'),
    pwd: line('ice-pwd'),
    fingerprint: Uint8Array.from(fp[1]!.split(':').map((h) => parseInt(h, 16))),
    candidates,
  };
}

export function formatSignal(s: Signal): string {
  const type = s.type === 'offer' ? 'O' : 'A';
  return [`${PREFIX}${s.version}`, type, s.ufrag, s.pwd, toBase64Url(s.fingerprint), s.candidates.join(',')].join('|');
}

/**
 * Reads a signalling string; null if it isn't one (some other QR code). Throws on one from an
 * incompatible build, with a message to show.
 */
export function parseSignal(text: string): Signal | null {
  const parts = text.trim().split('|');
  const head = parts[0]?.match(new RegExp(`^${PREFIX}(\\d+)$`));
  if (!head || parts.length !== 6 || (parts[1] !== 'O' && parts[1] !== 'A')) return null;
  const version = Number(head[1]);
  if (version !== PROTOCOL_VERSION) {
    throw new Error(`The other device runs a different version of the game (${version}, this one ${PROTOCOL_VERSION}): reload both`);
  }
  const fingerprint = fromBase64Url(parts[4]!);
  if (fingerprint.length !== 32) return null;
  return {
    version,
    type: parts[1] === 'O' ? 'offer' : 'answer',
    ufrag: parts[2]!,
    pwd: parts[3]!,
    fingerprint,
    candidates: parts[5]!.split(',').filter(Boolean),
  };
}

/** A full SDP for the data channel, rebuilt from a signal. */
export function descriptionOf(s: Signal): SessionDescription {
  const fingerprint = [...s.fingerprint].map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join(':');
  const candidates = s.candidates.map((hostPort, i) => {
    const at = hostPort.lastIndexOf(':');
    return `a=candidate:${i + 1} 1 udp 2122260223 ${hostPort.slice(0, at)} ${hostPort.slice(at + 1)} typ host`;
  });
  const sdp = [
    'v=0', 'o=- 0 0 IN IP4 127.0.0.1', 's=-', 't=0 0',
    'a=group:BUNDLE 0', 'a=msid-semantic: WMS',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0',
    ...candidates,
    `a=ice-ufrag:${s.ufrag}`, `a=ice-pwd:${s.pwd}`, 'a=ice-options:trickle',
    `a=fingerprint:sha-256 ${fingerprint}`,
    // The offerer lets the answerer pick its DTLS role; the answerer takes the client side
    `a=setup:${s.type === 'offer' ? 'actpass' : 'active'}`,
    'a=mid:0', 'a=sctp-port:5000', 'a=max-message-size:262144', '',
  ].join('\r\n');
  return { type: s.type, sdp };
}

function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  try {
    const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return new Uint8Array();
  }
}
