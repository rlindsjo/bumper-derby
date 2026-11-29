import { CAR } from '../sim/car';
import { TICK_RATE } from '../sim/game';
import type { BumpEvent, CarState, ContactEvent, ContactKind, DropEvent, DropKind, GameState } from '../sim/types';
import { trainsBoarded } from './items';

/**
 * Bump, skid, engine and countdown sounds, synthesized with Web Audio (no sample files to load).
 * The pure functions decide what to play and how loud; the Sound class only turns that
 * into audio nodes. Browsers only allow audio after a user gesture, so call `unlock()`
 * from a tap/click/key handler.
 */
export const SFX = {
  master: 0.8,
  /** Hits softer than this (closing speed, px/s) are silent. */
  bumpMinStrength: 35,
  /** Strength at which a hit is full volume. */
  bumpFullStrength: 450,
  /** Kerb hits sound a bit softer than car hits. */
  wallGain: 0.7,
  /** Sounds fade with distance from the listener (the camera): full volume within `near`, silent beyond `far` (px). */
  near: 250,
  far: 1400,
  /** Shortest gap (s) between two bump sounds, so a scraping contact doesn't machine-gun. */
  bumpGap: 0.07,
  /** At most this many bump sounds start per tick (the hardest win). */
  maxBumpsPerTick: 2,
  /** Skid loop volume at full slide, and how fast it follows (time constant, s). */
  skidGain: 0.28,
  skidAttack: 0.03,
  skidRelease: 0.08,
  /** Speed (px/s) at which a skid squeals at full volume. */
  skidFullSpeed: 350,
  /** Fake gearbox: upshift points as fractions of CAR.maxSpeed (the last gear runs to top speed). */
  gears: [0.3, 0.62] as const,
  /** Engine revs (0..1) at standstill, and just after an upshift. */
  idleRevs: 0.12,
  shiftRevs: 0.45,
  /** Engine note at no revs and at full revs (Hz). */
  engineLow: 42,
  engineHigh: 135,
  /** Engine volume at idle, extra at full revs, extra on the throttle. */
  engineIdleGain: 0.04,
  engineRevGain: 0.04,
  engineLoadGain: 0.035,
  /** How fast the engine note follows the revs (time constant, s); quick enough for a shift to be heard. */
  engineFollow: 0.06,
  /** Countdown beeps: 3-2-1 and GO (Hz, seconds). */
  beep: { freq: 520, len: 0.16 },
  go: { freq: 1040, len: 0.5 },
  beepGain: 0.3,
  /** Item box chime: quick rising notes (Hz) when the local car gets an item; just the first for a full slot. */
  pickupNotes: [880, 1320] as const,
  pickupNoteLen: 0.07,
  pickupGain: 0.18,
  /** Spark going off: an electric buzz this long (s) and loud. */
  zapLen: 0.35,
  zapGain: 0.3,
  /** Reverse charge going off: a slide-whistle "whee-ooo" this long (s) and loud, between these pitches (Hz). */
  swapLen: 0.5,
  swapGain: 0.22,
  swapPitch: [320, 1100] as const,
  /** Slow charge going off: a tape-stop "wooo-mp" this long (s) and loud, sinking from and to these pitches (Hz). */
  slowLen: 0.6,
  slowGain: 0.26,
  slowPitch: [260, 45] as const,
  /** Driving into oil: a wet "splurt" this long (s) and loud. */
  oilLen: 0.35,
  oilGain: 0.3,
  /** Driving into sand: a gritty "shhk" this long (s) and loud. */
  sandLen: 0.45,
  sandGain: 0.35,
  /** The local car dropping a patch: a little "plop" this loud, from and to these pitches (Hz). */
  plopGain: 0.2,
  plopPitch: [520, 140] as const,
  /** A car turning into an express train: a two-note steam whistle (a chord, Hz), this long (s) and loud. */
  hornNotes: [370, 466] as const,
  hornLen: 0.9,
  hornGain: 0.16,
};

/** 1 within `near` of the listener, falling off to 0 at `far`. */
export function distanceGain(dx: number, dy: number): number {
  const d = Math.hypot(dx, dy);
  if (d <= SFX.near) return 1;
  if (d >= SFX.far) return 0;
  const t = (d - SFX.near) / (SFX.far - SFX.near);
  return (1 - t) * (1 - t);
}

export interface BumpVoice {
  kind: BumpEvent['kind'];
  /** 0..1 */
  gain: number;
  /** 0..1, how hard the hit was: harder hits are lower, longer and more metallic. */
  hardness: number;
}

/** What a hit sounds like for a listener at (lx, ly), or null when it is too soft or far to hear. */
export function bumpVoice(e: BumpEvent, lx: number, ly: number): BumpVoice | null {
  if (e.strength < SFX.bumpMinStrength) return null;
  const hardness = Math.min((e.strength - SFX.bumpMinStrength) / (SFX.bumpFullStrength - SFX.bumpMinStrength), 1);
  const loud = 0.25 + 0.75 * Math.sqrt(hardness);
  const gain = loud * (e.kind === 'wall' ? SFX.wallGain : 1) * distanceGain(e.x - lx, e.y - ly);
  return gain > 0.01 ? { kind: e.kind, gain, hardness } : null;
}

/** The hits of one tick worth playing: audible ones, loudest first, at most `maxBumpsPerTick`. */
export function pickBumps(events: readonly BumpEvent[], lx: number, ly: number): BumpVoice[] {
  return events
    .map((e) => bumpVoice(e, lx, ly))
    .filter((v): v is BumpVoice => v !== null)
    .sort((a, b) => b.gain - a.gain)
    .slice(0, SFX.maxBumpsPerTick);
}

/**
 * How loud one tick's contact charges of one kind (spark shocks, ...) are for a listener at
 * (lx, ly): the nearest counts; 0 = none or out of earshot.
 */
export function contactLevel(events: readonly ContactEvent[], kind: ContactKind, lx: number, ly: number): number {
  return events.reduce((g, e) => (e.kind === kind ? Math.max(g, distanceGain(e.x - lx, e.y - ly)) : g), 0);
}

/** Loudness (0..1) of the horn for cars that turned into a train this tick, heard from (lx, ly): the nearest one wins. */
export function hornLevel(cars: readonly CarState[], lx: number, ly: number): number {
  return trainsBoarded(cars).reduce((g, c) => Math.max(g, distanceGain(c.x - lx, c.y - ly)), 0);
}

/** Loudness (0..1) of cars driving into `kind` patches this tick, heard from (lx, ly): the nearest one wins. */
export function dropHitLevel(events: readonly DropEvent[], kind: DropKind, lx: number, ly: number): number {
  return events.reduce((g, e) => (e.hit && e.kind === kind ? Math.max(g, distanceGain(e.x - lx, e.y - ly)) : g), 0);
}

/**
 * Skid loop level (0..1) for a car that is `marking` (laying skid marks) at `speed` px/s,
 * heard from (dx, dy) away.
 */
export function skidLevel(marking: boolean, speed: number, dx: number, dy: number): number {
  if (!marking) return 0;
  return (0.4 + 0.6 * Math.min(speed / SFX.skidFullSpeed, 1)) * distanceGain(dx, dy);
}

/**
 * Engine revs (0..1) for a forward or reverse speed (px/s) of a car with top speed `top`: rises
 * through each gear and drops back at an upshift, so acceleration sounds like a car changing gear.
 */
export function engineRevs(speed: number, top = CAR.maxSpeed): number {
  const f = Math.abs(speed) / top;
  const shifts = [0, ...SFX.gears, 1];
  for (let g = 0; g < shifts.length - 1; g++) {
    const lo = shifts[g]!;
    const hi = shifts[g + 1]!;
    if (f < hi || g === shifts.length - 2) {
      const start = g === 0 ? SFX.idleRevs : SFX.shiftRevs;
      return Math.min(start + (1 - start) * ((f - lo) / (hi - lo)), 1);
    }
  }
  return 1; // not reached
}

export interface EngineTone {
  /** Fundamental (Hz). */
  freq: number;
  /** 0..1 */
  gain: number;
  /** Low-pass cutoff (Hz): on the throttle the engine sounds brighter. */
  cutoff: number;
}

export function engineTone(speed: number, throttle: boolean, top = CAR.maxSpeed): EngineTone {
  const revs = engineRevs(speed, top);
  const load = throttle ? 1 : 0;
  return {
    freq: SFX.engineLow + (SFX.engineHigh - SFX.engineLow) * revs,
    gain: SFX.engineIdleGain + SFX.engineRevGain * revs + SFX.engineLoadGain * load,
    cutoff: 350 + 1100 * revs + 700 * load,
  };
}

/**
 * The countdown cue for the tick about to be stepped: 'beep' as each of 3, 2, 1 comes up,
 * 'go' on the tick the race starts, else null. Pure tick maths, so every peer beeps together.
 */
export function countdownCue(state: Pick<GameState, 'phase' | 'tick' | 'startTick'>): 'beep' | 'go' | null {
  if (state.phase !== 'countdown') return null;
  const left = state.startTick - state.tick;
  if (left === 0) return 'go';
  return left > 0 && left % TICK_RATE === 0 ? 'beep' : null;
}

export class Sound {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private readonly skids = new Map<string, GainNode>();
  private lastBump = -Infinity;
  private engineNodes: { oscs: OscillatorNode[]; filter: BiquadFilterNode; gain: GainNode } | null = null;
  private on = true;

  get enabled(): boolean {
    return this.on;
  }

  set enabled(on: boolean) {
    this.on = on;
    if (this.out && this.ctx) this.out.gain.setTargetAtTime(on ? SFX.master : 0, this.ctx.currentTime, 0.02);
  }

  /** Create or resume the audio context; must run in a user gesture handler (iOS, Chrome autoplay rules). */
  unlock(): void {
    if (typeof AudioContext === 'undefined') return;
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.out = this.ctx.createGain();
      this.out.gain.value = this.on ? SFX.master : 0;
      // Keeps several hits at once from clipping
      const limiter = this.ctx.createDynamicsCompressor();
      limiter.threshold.value = -10;
      limiter.ratio.value = 8;
      this.out.connect(limiter).connect(this.ctx.destination);
      this.noise = whiteNoise(this.ctx, 2);
    }
    // Refused outside a user gesture (e.g. on returning to the app); the next tap retries
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
  }

  /** Pause all audio (e.g. while the tab is hidden, since the skid levels stop being updated). */
  suspend(): void {
    if (this.ctx?.state === 'running') this.ctx.suspend().catch(() => {});
  }

  /** Play one tick's hits as heard from (lx, ly). */
  bumps(events: readonly BumpEvent[], lx: number, ly: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.on || ctx.state !== 'running' || events.length === 0) return;
    const voices = pickBumps(events, lx, ly);
    if (voices.length === 0 || ctx.currentTime - this.lastBump < SFX.bumpGap) return;
    this.lastBump = ctx.currentTime;
    for (const v of voices) {
      if (v.kind === 'car') this.carHit(v);
      else this.wallHit(v);
    }
  }

  /** Item box chime for the local car: two rising notes. */
  pickup(): void {
    const ctx = this.ctx;
    if (!ctx || !this.on || ctx.state !== 'running') return;
    SFX.pickupNotes.forEach((freq, i) => {
      const t = ctx.currentTime + i * SFX.pickupNoteLen;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(SFX.pickupGain, t + 0.005);
      env.gain.exponentialRampToValueAtTime(0.001, t + SFX.pickupNoteLen * 1.8);
      osc.connect(env).connect(this.out!);
      osc.start(t);
      osc.stop(t + SFX.pickupNoteLen * 2);
    });
  }

  /** One tick's contact charges going off, heard from (lx, ly). */
  contacts(events: readonly ContactEvent[], lx: number, ly: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.on || ctx.state !== 'running' || events.length === 0) return;
    const zap = contactLevel(events, 'spark', lx, ly);
    if (zap >= 0.01) this.zap(ctx, zap);
    const swap = contactLevel(events, 'reverse', lx, ly);
    if (swap >= 0.01) this.swap(ctx, swap);
    const slow = contactLevel(events, 'slow', lx, ly);
    if (slow >= 0.01) this.slowDown(ctx, slow);
  }

  /** One tick's oil and sand patches, heard from (lx, ly): hits for everyone, a plop when `localId` drops one. */
  drops(events: readonly DropEvent[], localId: string, lx: number, ly: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.on || ctx.state !== 'running' || events.length === 0) return;
    const t = ctx.currentTime;
    const oil = dropHitLevel(events, 'oil', lx, ly);
    if (oil >= 0.01) {
      // Wet: a low, closing filter on noise, with a falling blob of a tone underneath
      this.noiseBurst(t, 'lowpass', 700, 2, SFX.oilLen, SFX.oilGain * oil);
      this.tone(ctx, 'sine', 300, 70, SFX.oilLen, SFX.oilGain * oil * 0.8);
    }
    const sand = dropHitLevel(events, 'sand', lx, ly);
    if (sand >= 0.01) this.noiseBurst(t, 'bandpass', 2200, 0.6, SFX.sandLen, SFX.sandGain * sand);
    if (events.some((e) => !e.hit && e.car === localId)) {
      const [high, low] = SFX.plopPitch;
      this.tone(ctx, 'sine', high, low, 0.12, SFX.plopGain);
    }
  }

  /** A car turning into an express train this tick, heard from (lx, ly): a steam whistle. */
  trains(cars: readonly CarState[], lx: number, ly: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.on || ctx.state !== 'running') return;
    const level = hornLevel(cars, lx, ly);
    if (level < 0.01) return;
    const t = ctx.currentTime;
    const len = SFX.hornLen;
    // Breathy: sawtooths through a soft lowpass, a little steam hiss on top, sagging at the end
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1500;
    // Held like a whistle, not plucked: swell in, hold, die away
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(SFX.hornGain * level, t + 0.06);
    env.gain.setValueAtTime(SFX.hornGain * level, t + len * 0.7);
    env.gain.linearRampToValueAtTime(0, t + len);
    filter.connect(env).connect(this.out!);
    for (const freq of SFX.hornNotes) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq * 0.97, t);
      osc.frequency.linearRampToValueAtTime(freq, t + 0.08);
      osc.frequency.setValueAtTime(freq, t + len * 0.7);
      osc.frequency.linearRampToValueAtTime(freq * 0.94, t + len);
      osc.connect(filter);
      osc.start(t);
      osc.stop(t + len + 0.05);
    }
    this.noiseBurst(t, 'highpass', 3000, 0.7, len * 0.8, SFX.hornGain * level * 0.4);
  }

  /** A short tone sliding from `from` to `to` Hz. */
  private tone(ctx: AudioContext, type: OscillatorType, from: number, to: number, len: number, gain: number): void {
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + len);
    osc.connect(envelope(ctx, t, len, gain)).connect(this.out!);
    osc.start(t);
    osc.stop(t + len + 0.05);
  }

  /** A slow charge: a tape grinding to a halt, pitch and brightness sinking together. */
  private slowDown(ctx: AudioContext, level: number): void {
    const t = ctx.currentTime;
    const len = SFX.slowLen;
    const [high, low] = SFX.slowPitch;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(high, t);
    osc.frequency.exponentialRampToValueAtTime(low, t + len);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2400, t);
    filter.frequency.exponentialRampToValueAtTime(200, t + len);
    const env = envelope(ctx, t, len, SFX.slowGain * level);
    osc.connect(filter).connect(env).connect(this.out!);
    osc.start(t);
    osc.stop(t + len + 0.05);
  }

  /** A reverse charge: a slide whistle up and back down, with a dizzy vibrato. */
  private swap(ctx: AudioContext, level: number): void {
    const t = ctx.currentTime;
    const len = SFX.swapLen;
    const [low, high] = SFX.swapPitch;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(low, t);
    osc.frequency.exponentialRampToValueAtTime(high, t + len * 0.35);
    osc.frequency.exponentialRampToValueAtTime(low * 0.8, t + len);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 14;
    const depth = ctx.createGain();
    depth.gain.value = 40;
    lfo.connect(depth).connect(osc.frequency);
    const env = envelope(ctx, t, len, SFX.swapGain * level);
    osc.connect(env).connect(this.out!);
    for (const o of [osc, lfo]) {
      o.start(t);
      o.stop(t + len + 0.05);
    }
  }

  /** A spark shock: a crackling electric buzz. */
  private zap(ctx: AudioContext, level: number): void {
    const t = ctx.currentTime;
    const len = SFX.zapLen;
    const gain = SFX.zapGain * level;
    // A buzzing sawtooth whose pitch jumps about, plus a hiss of crackle
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    for (let i = 0; i <= 8; i++) osc.frequency.setValueAtTime(70 + Math.random() * 90, t + (i * len) / 8);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 900;
    filter.Q.value = 0.7;
    const env = envelope(ctx, t, len, gain);
    osc.connect(filter).connect(env).connect(this.out!);
    osc.start(t);
    osc.stop(t + len + 0.05);
    this.noiseBurst(t, 'highpass', 3500, 0.8, len * 0.8, gain * 0.6);
  }

  /** Countdown beep or GO tone. */
  cue(cue: 'beep' | 'go'): void {
    const ctx = this.ctx;
    if (!ctx || !this.on || ctx.state !== 'running') return;
    const { freq, len } = cue === 'go' ? SFX.go : SFX.beep;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.value = freq;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = freq * 3; // takes the edge off the square wave
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(SFX.beepGain, t + 0.005);
    env.gain.setValueAtTime(SFX.beepGain, t + len * 0.7);
    env.gain.linearRampToValueAtTime(0, t + len);
    osc.connect(filter).connect(env).connect(this.out!);
    osc.start(t);
    osc.stop(t + len + 0.02);
  }

  /** The local car's engine; null (e.g. while the menu is up) makes it fall silent. */
  engine(tone: EngineTone | null): void {
    const ctx = this.ctx;
    if (!ctx || !this.out) return;
    if (!this.engineNodes) {
      if (!tone) return;
      this.engineNodes = this.engineLoop();
    }
    const { oscs, filter, gain } = this.engineNodes;
    const t = ctx.currentTime;
    gain.gain.setTargetAtTime(tone ? tone.gain : 0, t, 0.08);
    if (!tone) return;
    // A sawtooth for the note and a square an octave down for the rumble
    oscs[0]!.frequency.setTargetAtTime(tone.freq, t, SFX.engineFollow);
    oscs[1]!.frequency.setTargetAtTime(tone.freq / 2, t, SFX.engineFollow);
    filter.frequency.setTargetAtTime(tone.cutoff, t, SFX.engineFollow);
  }

  private engineLoop(): NonNullable<Sound['engineNodes']> {
    const ctx = this.ctx!;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 2;
    filter.connect(gain).connect(this.out!);
    const oscs = (['sawtooth', 'square'] as const).map((type, i) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = SFX.engineLow / (i + 1);
      const mix = ctx.createGain();
      mix.gain.value = i === 0 ? 0.6 : 0.5;
      osc.connect(mix).connect(filter);
      osc.start();
      return osc;
    });
    return { oscs, filter, gain };
  }

  /**
   * Set each car's skid loop: `level` 0..1 (0 = silent), already scaled for distance.
   * Cars not listed fall silent.
   */
  skid(levels: ReadonlyMap<string, number>): void {
    const ctx = this.ctx;
    if (!ctx || !this.out || !this.noise) return;
    for (const [id, level] of levels) if (level > 0 && !this.skids.has(id)) this.skids.set(id, this.skidLoop());
    for (const [id, gain] of this.skids) {
      const target = (levels.get(id) ?? 0) * SFX.skidGain;
      const rising = target > gain.gain.value;
      gain.gain.setTargetAtTime(target, ctx.currentTime, rising ? SFX.skidAttack : SFX.skidRelease);
    }
  }

  /** A looping, squealing noise band; starts silent. */
  private skidLoop(): GainNode {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    // Random start so several cars don't phase into one sound
    const offset = Math.random() * this.noise!.duration;
    const squeal = ctx.createBiquadFilter();
    squeal.type = 'bandpass';
    squeal.frequency.value = 1500 + Math.random() * 500;
    squeal.Q.value = 9;
    // A slow wobble of the band makes it sound like rubber rather than hiss
    const wobble = ctx.createOscillator();
    const depth = ctx.createGain();
    wobble.frequency.value = 7 + Math.random() * 4;
    depth.gain.value = 180;
    wobble.connect(depth).connect(squeal.frequency);
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(squeal).connect(gain).connect(this.out!);
    src.start(0, offset);
    wobble.start();
    return gain;
  }

  /** Car on car: a low body thump plus a short metallic clank. */
  private carHit(v: BumpVoice): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const len = 0.12 + 0.18 * v.hardness;
    this.thump(t, 150 - 50 * v.hardness, 45, len, v.gain);
    this.noiseBurst(t, 'bandpass', 2400 - 900 * v.hardness, 1.5, len * 0.8, v.gain * (0.35 + 0.45 * v.hardness));
    // A hard hit also rattles: a second, quieter clank just after
    if (v.hardness > 0.5) this.noiseBurst(t + 0.05, 'bandpass', 3200, 3, 0.08, v.gain * 0.3 * v.hardness);
  }

  /** Car on kerb: a duller, rubbery thud. */
  private wallHit(v: BumpVoice): void {
    const t = this.ctx!.currentTime;
    const len = 0.1 + 0.12 * v.hardness;
    this.thump(t, 110 - 30 * v.hardness, 40, len, v.gain);
    this.noiseBurst(t, 'lowpass', 600 + 400 * v.hardness, 1, len * 0.7, v.gain * 0.5);
  }

  /** A sine dropping in pitch with a fast decay. */
  private thump(t: number, from: number, to: number, len: number, gain: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + len);
    const env = envelope(ctx, t, len, gain);
    osc.connect(env).connect(this.out!);
    osc.start(t);
    osc.stop(t + len + 0.02);
  }

  private noiseBurst(t: number, type: BiquadFilterType, freq: number, q: number, len: number, gain: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const env = envelope(ctx, t, len, gain);
    src.connect(filter).connect(env).connect(this.out!);
    src.start(t, Math.random() * (this.noise!.duration - len));
    src.stop(t + len + 0.02);
  }
}

/** Gain node with a near-instant attack and an exponential-ish decay over `len` seconds. */
function envelope(ctx: AudioContext, t: number, len: number, peak: number): GainNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + 0.004);
  g.gain.setTargetAtTime(0, t + 0.004, len / 4);
  return g;
}

function whiteNoise(ctx: AudioContext, seconds: number): AudioBuffer {
  const buf = ctx.createBuffer(1, Math.round(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}
