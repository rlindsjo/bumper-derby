import { descriptionOf, encodeSignal, parseSignal } from './signal';

/** Longest wait for the browser to list its network addresses before giving up on more. */
const GATHER_TIMEOUT_MS = 2000;

/**
 * One WebRTC connection between the host and one guest (the host keeps one per guest).
 * Two data channels, set up on both sides with fixed ids so neither waits for the other:
 * `fast` (unordered, never resent) for inputs and snapshots, where only the newest matters,
 * and `reliable` (ordered) for lobby, start and results.
 */
export class Peer {
  private readonly pc = new RTCPeerConnection({ iceServers: [] });
  readonly fast = this.pc.createDataChannel('fast', { negotiated: true, id: 0, ordered: false, maxRetransmits: 0 });
  readonly reliable = this.pc.createDataChannel('reliable', { negotiated: true, id: 1 });
  /** Resolves once both channels are open. */
  readonly opened: Promise<void>;
  /** Called once when the connection is lost for good or closed. */
  onclose: (() => void) | null = null;
  /** Called when the connection state changes; 'disconnected' may still recover. */
  onstate: ((state: RTCPeerConnectionState) => void) | null = null;
  private closed = false;

  constructor() {
    const open = (channel: RTCDataChannel): Promise<void> =>
      new Promise((resolve) => {
        if (channel.readyState === 'open') resolve();
        else channel.addEventListener('open', () => resolve(), { once: true });
      });
    this.opened = Promise.all([open(this.fast), open(this.reliable)]).then(() => undefined);
    for (const channel of [this.fast, this.reliable]) channel.addEventListener('close', () => this.close());
    this.pc.addEventListener('connectionstatechange', () => {
      this.onstate?.(this.pc.connectionState);
      if (this.pc.connectionState === 'failed' || this.pc.connectionState === 'closed') this.close();
    });
  }

  /** Host: the offer to show as a QR code. */
  async offer(): Promise<string> {
    await this.pc.setLocalDescription(await this.pc.createOffer());
    return this.localSignal();
  }

  /** Guest: takes the host's offer and returns the answer to show back. */
  async answer(offer: string): Promise<string> {
    await this.pc.setRemoteDescription(remoteDescription(offer, 'offer'));
    await this.pc.setLocalDescription(await this.pc.createAnswer());
    return this.localSignal();
  }

  /** Host: takes the guest's answer; the channels open shortly after. */
  async accept(answer: string): Promise<void> {
    await this.pc.setRemoteDescription(remoteDescription(answer, 'answer'));
  }

  /** Connection state, for a status readout. */
  get state(): RTCPeerConnectionState {
    return this.pc.connectionState;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.pc.close();
    this.onclose?.();
  }

  private async localSignal(): Promise<string> {
    await gathered(this.pc);
    const local = this.pc.localDescription;
    if (!local || (local.type !== 'offer' && local.type !== 'answer')) throw new Error('No local description');
    const signal = encodeSignal({ type: local.type, sdp: local.sdp });
    if (signal.endsWith('|')) throw new Error('This device found no network address; is it on Wi-Fi?');
    return signal;
  }
}

/** Parses a scanned or pasted string as the expected kind of signal, with errors fit to show. */
function remoteDescription(text: string, type: 'offer' | 'answer'): RTCSessionDescriptionInit {
  const signal = parseSignal(text);
  if (!signal) throw new Error('That is not a Bumper Derby code');
  if (signal.type !== type) {
    throw new Error(type === 'offer' ? 'That is a guest\'s code: scan the host\'s' : 'That is a host\'s code: scan the guest\'s');
  }
  return descriptionOf(signal);
}

/** Waits until the browser has listed its addresses (all of them, or for at most a while). */
function gathered(pc: RTCPeerConnection): Promise<void> {
  return new Promise((resolve) => {
    if (pc.iceGatheringState === 'complete') return resolve();
    const done = (): void => {
      if (pc.iceGatheringState === 'complete') resolve();
    };
    pc.addEventListener('icegatheringstatechange', done);
    setTimeout(resolve, GATHER_TIMEOUT_MS);
  });
}
