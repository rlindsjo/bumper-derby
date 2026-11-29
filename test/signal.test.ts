import { describe, expect, it } from 'vitest';
import {
  PROTOCOL_VERSION, descriptionOf, encodeSignal, formatSignal, parseSignal, signalOf, type SessionDescription,
} from '../src/net/signal';

const FP = 'A1:B2:C3:D4:E5:F6:07:18:29:3A:4B:5C:6D:7E:8F:90:A1:B2:C3:D4:E5:F6:07:18:29:3A:4B:5C:6D:7E:8F:90';

/** Shaped like a Chrome data-channel offer: an mDNS candidate, a LAN IPv4 one, IPv6 and a TCP one. */
const CHROME_OFFER: SessionDescription = {
  type: 'offer',
  sdp: [
    'v=0', 'o=- 4611731400430051336 2 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0',
    'a=extmap-allow-mixed', 'a=msid-semantic: WMS',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0',
    'a=candidate:1467250027 1 udp 2122260223 3f4c4a8e-51a2-4b8e-9c1d-0123456789ab.local 56143 typ host generation 0 network-id 1',
    'a=candidate:2999745851 1 udp 2122194687 192.168.1.23 61447 typ host generation 0 network-id 2',
    'a=candidate:3015212141 1 udp 2122129151 fd00::1c2b:3a4d 52001 typ host generation 0 network-id 3',
    'a=candidate:4233069003 1 tcp 1518280447 192.168.1.23 9 typ host tcptype active generation 0 network-id 2',
    'a=ice-ufrag:aBcD', 'a=ice-pwd:0123456789abcdefghijkl', 'a=ice-options:trickle',
    `a=fingerprint:sha-256 ${FP}`, 'a=setup:actpass', 'a=mid:0', 'a=sctp-port:5000', 'a=max-message-size:262144', '',
  ].join('\r\n'),
};

describe('signalling strings', () => {
  it('keep what the other side needs: credentials, fingerprint and UDP host candidates (no IPv6)', () => {
    const signal = parseSignal(encodeSignal(CHROME_OFFER))!;
    expect(signal.type).toBe('offer');
    expect(signal.version).toBe(PROTOCOL_VERSION);
    expect(signal.ufrag).toBe('aBcD');
    expect(signal.pwd).toBe('0123456789abcdefghijkl');
    expect(signal.candidates).toEqual(['3f4c4a8e-51a2-4b8e-9c1d-0123456789ab.local:56143', '192.168.1.23:61447']);
  });

  it('are short enough for an easily scanned QR code', () => {
    expect(encodeSignal(CHROME_OFFER).length).toBeLessThan(160);
  });

  it('rebuild an SDP with the same credentials, fingerprint and candidates', () => {
    const rebuilt = descriptionOf(parseSignal(encodeSignal(CHROME_OFFER))!);
    expect(rebuilt.type).toBe('offer');
    expect(rebuilt.sdp).toContain(`a=fingerprint:sha-256 ${FP}`);
    expect(rebuilt.sdp).toContain('a=setup:actpass');
    expect(rebuilt.sdp).toContain('192.168.1.23 61447 typ host');
    expect(rebuilt.sdp).toContain('0123456789ab.local 56143 typ host');
    // And survive another round trip unchanged
    expect(encodeSignal(rebuilt)).toBe(encodeSignal(CHROME_OFFER));
  });

  it('make the answerer the DTLS client', () => {
    const answer = { ...signalOf(CHROME_OFFER), type: 'answer' as const };
    expect(descriptionOf(answer).sdp).toContain('a=setup:active');
    expect(parseSignal(formatSignal(answer))!.type).toBe('answer');
  });

  it('ignore other QR codes, and refuse ones from a different version of the game', () => {
    expect(parseSignal('https://example.com')).toBeNull();
    expect(parseSignal('BD1|X|a|b|c|d')).toBeNull();
    const other = formatSignal({ ...signalOf(CHROME_OFFER), version: PROTOCOL_VERSION + 1 });
    expect(() => parseSignal(other)).toThrow(/different version/);
  });

  it('need a fingerprint and ICE credentials in the SDP', () => {
    expect(() => signalOf({ type: 'offer', sdp: CHROME_OFFER.sdp.replace(/a=fingerprint.*\r\n/, '') })).toThrow(/fingerprint/);
    expect(() => signalOf({ type: 'offer', sdp: CHROME_OFFER.sdp.replace(/a=ice-pwd.*\r\n/, '') })).toThrow(/ice-pwd/);
  });
});
