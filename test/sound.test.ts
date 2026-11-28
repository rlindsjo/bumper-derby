import { describe, expect, it } from 'vitest';
import { Effects } from '../src/render/effects';
import { SFX, bumpVoice, distanceGain, pickBumps, skidLevel } from '../src/render/sound';
import type { BumpEvent, CarState } from '../src/sim/types';

function bump(strength: number, over: Partial<BumpEvent> = {}): BumpEvent {
  return { kind: 'car', x: 0, y: 0, nx: 1, ny: 0, strength, cars: ['a', 'b'], ...over };
}

describe('sound levels', () => {
  it('is full volume near the listener and fades out with distance', () => {
    expect(distanceGain(0, 0)).toBe(1);
    expect(distanceGain(SFX.near, 0)).toBe(1);
    const mid = distanceGain((SFX.near + SFX.far) / 2, 0);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    expect(distanceGain(0, SFX.far)).toBe(0);
  });

  it('makes harder hits louder and harder, nudges silent', () => {
    expect(bumpVoice(bump(SFX.bumpMinStrength - 1), 0, 0)).toBeNull();
    const soft = bumpVoice(bump(80), 0, 0)!;
    const hard = bumpVoice(bump(400), 0, 0)!;
    expect(hard.gain).toBeGreaterThan(soft.gain);
    expect(hard.hardness).toBeGreaterThan(soft.hardness);
    expect(bumpVoice(bump(10_000), 0, 0)!).toMatchObject({ gain: 1, hardness: 1 });
  });

  it('plays kerb hits softer than car hits, and far hits not at all', () => {
    expect(bumpVoice(bump(300, { kind: 'wall' }), 0, 0)!.gain).toBeLessThan(bumpVoice(bump(300), 0, 0)!.gain);
    expect(bumpVoice(bump(1000), SFX.far, 0)).toBeNull();
  });

  it('plays only the loudest few hits of a tick', () => {
    const events = [bump(100), bump(500), bump(10), bump(300), bump(200)];
    const voices = pickBumps(events, 0, 0);
    expect(voices).toHaveLength(SFX.maxBumpsPerTick);
    expect(voices[0]!.gain).toBeGreaterThanOrEqual(voices[1]!.gain);
    expect(voices[0]!.hardness).toBe(bumpVoice(bump(500), 0, 0)!.hardness);
  });

  it('squeals only while marking, louder when faster', () => {
    expect(skidLevel(false, 300, 0, 0)).toBe(0);
    expect(skidLevel(true, 300, 0, 0)).toBeGreaterThan(skidLevel(true, 100, 0, 0));
    expect(skidLevel(true, 1000, 0, 0)).toBe(1);
    expect(skidLevel(true, 300, SFX.far, 0)).toBe(0);
  });
});

describe('Effects.isMarking', () => {
  const car = (over: Partial<CarState>): CarState => ({
    id: 'a', x: 0, y: 0, angle: 0, vx: 0, vy: 0, spin: 0, skid: 0, steering: 0, onRoad: true,
    s: 0, progress: 0, penalty: 0, jumpStart: false, finishTick: null, ...over,
  });

  it('is true while sliding and false once the car grips again', () => {
    const fx = new Effects(() => 0.5);
    expect(fx.isMarking('a')).toBe(false);
    fx.update([car({ vx: 200, vy: 150 })], 1 / 60);
    expect(fx.isMarking('a')).toBe(true);
    fx.update([car({ vx: 200, vy: 0 })], 1 / 60);
    expect(fx.isMarking('a')).toBe(false);
  });
});
