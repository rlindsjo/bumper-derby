import { describe, expect, it } from 'vitest';
import { STOCK_SPEC } from '../src/sim/spec';
import { Effects } from '../src/render/effects';
import { SFX, bumpVoice, countdownCue, distanceGain, engineRevs, engineTone, pickBumps, skidLevel, contactLevel, dropHitLevel, hornLevel } from '../src/render/sound';
import { ITEMS } from '../src/sim/items';
import { CAR } from '../src/sim/car';
import { TICK_RATE, createGame, stepGame } from '../src/sim/game';
import { track1 } from './helpers';
import type { BumpEvent, CarState } from '../src/sim/types';

function bump(strength: number, over: Partial<BumpEvent> = {}): BumpEvent {
  return { kind: 'car', x: 0, y: 0, nx: 1, ny: 0, strength, cars: ['a', 'b'], powered: false, train: false, ...over };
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
    id: 'a', spec: { ...STOCK_SPEC }, ai: false, trainTime: 0, trainS: 0, trainOffset: 0, trainKnockTime: 0, x: 0, y: 0, angle: 0, vx: 0, vy: 0, spin: 0, skid: 0, steering: 0, braking: false, onRoad: true,
    s: 0, progress: 0, penalty: 0, jumpStart: false, finishTick: null,
    item: null, charges: 0, useHeld: false, bumpTime: 0, boostTime: 0,
    sparkTime: 0, shockTime: 0, shockSteer: 0, shockHold: 0, reverseTime: 0, reversedTime: 0, slowTime: 0, slowedTime: 0, oilTime: 0, sandTime: 0, sandedTime: 0, lapTicks: [], ...over,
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

describe('engine', () => {
  it('idles at standstill and is at full revs at top speed', () => {
    expect(engineRevs(0)).toBe(SFX.idleRevs);
    expect(engineRevs(CAR.maxSpeed)).toBe(1);
    expect(engineRevs(CAR.maxSpeed * 1.5)).toBe(1); // shoved past top speed
  });

  it('revs up through each gear and drops at the upshifts', () => {
    for (const shift of SFX.gears) {
      const v = shift * CAR.maxSpeed;
      expect(engineRevs(v - 1)).toBeGreaterThan(0.95);
      expect(engineRevs(v)).toBeCloseTo(SFX.shiftRevs, 5);
    }
    expect(engineRevs(100)).toBeGreaterThan(engineRevs(50));
  });

  it('sounds the same reversing as going forward at that speed', () => {
    expect(engineRevs(-80)).toBe(engineRevs(80));
  });

  it('is higher with revs and louder and brighter on the throttle', () => {
    expect(engineTone(300, false).freq).toBeGreaterThan(engineTone(0, false).freq);
    const coast = engineTone(200, false);
    const gas = engineTone(200, true);
    expect(gas.freq).toBe(coast.freq);
    expect(gas.gain).toBeGreaterThan(coast.gain);
    expect(gas.cutoff).toBeGreaterThan(coast.cutoff);
  });
});

describe('countdown cues', () => {
  it('beeps for 3, 2, 1 and plays GO on the tick the race starts', () => {
    const track = track1();
    const state = createGame(track, ['a'], { countdown: 3 });
    const cues: [number, string][] = [];
    while (state.phase !== 'racing' || state.tick < state.startTick + TICK_RATE) {
      const cue = countdownCue(state);
      if (cue) cues.push([state.tick, cue]);
      stepGame(track, state, new Map());
    }
    expect(cues).toEqual([
      [0, 'beep'],
      [TICK_RATE, 'beep'],
      [2 * TICK_RATE, 'beep'],
      [3 * TICK_RATE, 'go'],
    ]);
  });
});

describe('zap sound', () => {
  it('is as loud as the nearest spark shock, silent without one or out of earshot', () => {
    expect(contactLevel([], 'spark', 0, 0)).toBe(0);
    expect(contactLevel([{ kind: 'spark', from: 'a', to: 'b', x: 10, y: 0 }], 'spark', 0, 0)).toBe(1);
    expect(contactLevel([{ kind: 'spark', from: 'a', to: 'b', x: SFX.far + 10, y: 0 }], 'spark', 0, 0)).toBe(0);
    const near = contactLevel([{ kind: 'spark', from: 'a', to: 'b', x: 600, y: 0 }, { kind: 'spark', from: 'c', to: 'd', x: 2000, y: 0 }], 'spark', 0, 0);
    expect(near).toBeCloseTo(distanceGain(600, 0));
  });

  it('counts only events of the asked kind', () => {
    const events = [{ kind: 'reverse' as const, from: 'a', to: 'b', x: 10, y: 0 }];
    expect(contactLevel(events, 'spark', 0, 0)).toBe(0);
    expect(contactLevel(events, 'reverse', 0, 0)).toBe(1);
    expect(contactLevel(events, 'slow', 0, 0)).toBe(0);
  });
});

describe('oil and sand sounds', () => {
  it('are as loud as the nearest car driving into that kind of patch; drops make no hit sound', () => {
    const events = [
      { kind: 'oil' as const, car: 'a', x: 600, y: 0, hit: true },
      { kind: 'oil' as const, car: 'b', x: 2000, y: 0, hit: true },
      { kind: 'sand' as const, car: 'c', x: 10, y: 0, hit: false },
    ];
    expect(dropHitLevel(events, 'oil', 0, 0)).toBeCloseTo(distanceGain(600, 0));
    expect(dropHitLevel(events, 'sand', 0, 0)).toBe(0);
    expect(dropHitLevel([], 'oil', 0, 0)).toBe(0);
  });
});

describe('hornLevel', () => {
  const at = (x: number, trainTime: number): CarState => ({ ...createGame(track1(), ['a']).cars[0]!, x, y: 0, trainTime });
  it('sounds for a car that just turned into a train, fading with distance', () => {
    expect(hornLevel([at(0, ITEMS.trainDuration)], 0, 0)).toBe(1);
    expect(hornLevel([at(SFX.far + 10, ITEMS.trainDuration)], 0, 0)).toBe(0);
  });
  it('is silent for a train already under way', () => {
    expect(hornLevel([at(0, ITEMS.trainDuration - 1 / TICK_RATE)], 0, 0)).toBe(0);
  });
});
