import { describe, expect, it } from 'vitest';
import { STOCK_SPEC } from '../src/sim/spec';
import { ALL_ABOARD_TIME, BOX_GROW, DROP_DRY, DROP_SPREAD, ITEM_LOOKS, SAND_SVG, allAboard, trainMorph, trainsBoarded, boostFlame, dropBlobs, dropFade, boxScale, crackle, itemSlot, gooBlobs, localPickup, reverseArrows, svgDataUrl } from '../src/render/items';
import { ITEMS } from '../src/sim/items';
import { Effects, FX, brakesHard, hapticMs, isSliding, turnAccel, cornersHard, CORNER_MARKS, popAlpha, popScale, popWord, rearWheels, sparkCount } from '../src/render/effects';
import type { SteeringKind } from '../src/render/effects';
import type { BumpEvent, CarState, DropEvent } from '../src/sim/types';

/** Small deterministic PRNG so tests don't depend on Math.random. */
function lcg(seed = 1): () => number {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

function bump(strength: number, over: Partial<BumpEvent> = {}): BumpEvent {
  return { kind: 'car', x: 100, y: 100, nx: 1, ny: 0, strength, cars: ['a', 'b'], powered: false, train: false, ...over };
}

function car(over: Partial<CarState> = {}): CarState {
  return {
    id: 'a', spec: { ...STOCK_SPEC }, ai: false, trainTime: 0, trainS: 0, trainOffset: 0, trainKnockTime: 0, x: 0, y: 0, angle: 0, vx: 0, vy: 0, spin: 0, skid: 0, steering: 0, braking: false, onRoad: true,
    s: 0, progress: 0, penalty: 0, jumpStart: false, finishTick: null,
    item: null, charges: 0, useHeld: false, bumpTime: 0, boostTime: 0,
    sparkTime: 0, shockTime: 0, shockSteer: 0, shockHold: 0, reverseTime: 0, reversedTime: 0, slowTime: 0, slowedTime: 0, oilTime: 0, sandTime: 0, sandedTime: 0, lapTicks: [], ...over,
  };
}

describe('hit feedback levels', () => {
  it('pops bigger words for harder car hits, nothing for a nudge', () => {
    expect(popWord('car', 60)).toBeNull();
    expect(popWord('car', 150)).toBe('BONK!');
    expect(popWord('car', 300)).toBe('BAM!');
    expect(popWord('car', 600)).toBe('CRASH!');
  });

  it('pops a bump mode word for powered car hits, but not for a nudge', () => {
    expect(popWord('car', 150, true)).toBe(FX.poweredWord);
    expect(popWord('car', 600, true)).toBe(FX.poweredWord);
    expect(popWord('car', 30, true)).toBeNull();
  });

  it('only pops on really hard kerb hits', () => {
    expect(popWord('wall', 200)).toBeNull();
    expect(popWord('wall', 400)).toBe('THUD!');
  });

  it('makes more sparks for harder hits, up to a cap', () => {
    expect(sparkCount(FX.sparkMinStrength - 1)).toBe(0);
    expect(sparkCount(100)).toBeGreaterThan(0);
    expect(sparkCount(400)).toBeGreaterThan(sparkCount(100));
    expect(sparkCount(10_000)).toBe(FX.maxSparks);
  });

  it('vibrates only for noticeable hits, briefly', () => {
    expect(hapticMs(50)).toBe(0);
    expect(hapticMs(200)).toBeGreaterThan(0);
    expect(hapticMs(10_000)).toBeLessThanOrEqual(60);
  });

  it('pops overshoot, then settle at full size', () => {
    expect(popScale(0)).toBe(0);
    expect(Math.max(...[0.05, 0.1, 0.15].map(popScale))).toBeGreaterThan(1);
    expect(popScale(FX.popLife * 0.5)).toBe(1);
  });

  it('pops are see-through and fade out', () => {
    expect(popAlpha(0)).toBe(FX.popOpacity);
    expect(FX.popOpacity).toBeLessThan(1);
    expect(popAlpha(FX.popLife * 0.9)).toBeLessThan(FX.popOpacity);
    expect(popAlpha(FX.popLife)).toBe(0);
  });
});

describe('Effects', () => {
  it('spawns sparks and a pop for a hit, and they expire', () => {
    const fx = new Effects(lcg());
    fx.addBumps([bump(300)], 'nobody');
    expect(fx.sparks).toHaveLength(sparkCount(300));
    expect(fx.pops.map((p) => p.word)).toEqual(['BAM!']);
    for (let i = 0; i < 60; i++) fx.update([], 1 / 60);
    expect(fx.sparks).toHaveLength(0);
    expect(fx.pops).toHaveLength(0);
  });

  it('does not stack pops for repeated contacts in the same spot', () => {
    const fx = new Effects(lcg());
    fx.addBumps([bump(300)], 'x');
    fx.update([], 1 / 60);
    fx.addBumps([bump(250, { x: 110 })], 'x');
    expect(fx.pops).toHaveLength(1);
    fx.addBumps([bump(250, { x: 400 })], 'x'); // elsewhere on the track
    expect(fx.pops).toHaveLength(2);
  });

  it('sends kerb sparks back over the road', () => {
    const fx = new Effects(lcg(7));
    fx.addBumps([bump(400, { kind: 'wall', nx: 0, ny: -1, cars: ['a'] })], 'x');
    expect(fx.sparks.length).toBeGreaterThan(5);
    for (const s of fx.sparks) expect(s.vy).toBeLessThanOrEqual(0);
  });

  it('shakes the camera only when the local car is hit, and settles', () => {
    const fx = new Effects(lcg());
    expect(fx.addBumps([bump(400)], 'c')).toBe(0);
    expect(fx.shake()).toEqual({ x: 0, y: 0 });

    expect(fx.addBumps([bump(400)], 'a')).toBe(400);
    expect(fx.trauma).toBeGreaterThan(0.5);
    for (let i = 0; i < 20; i++) {
      const { x, y } = fx.shake();
      expect(Math.abs(x)).toBeLessThanOrEqual(FX.maxShake);
      expect(Math.abs(y)).toBeLessThanOrEqual(FX.maxShake);
    }
    for (let i = 0; i < 60; i++) fx.update([], 1 / 60);
    expect(fx.shake()).toEqual({ x: 0, y: 0 });
  });

  it('shakes less for a kerb hit than for a car hit of the same strength', () => {
    const wall = new Effects(lcg());
    const hit = new Effects(lcg());
    wall.addBumps([bump(200, { kind: 'wall', cars: ['a'] })], 'a');
    hit.addBumps([bump(200)], 'a');
    expect(wall.trauma).toBeLessThan(hit.trauma);
  });
});

describe('skid marks', () => {
  /** Moves the car with its velocity for `ticks` frames, updating the effects. */
  function drive(fx: Effects, c: CarState, ticks: number): void {
    for (let i = 0; i < ticks; i++) {
      c.x += c.vx / 60;
      c.y += c.vy / 60;
      fx.update([c], 1 / 60);
    }
  }

  it('slides sideways or skids after a bump → marks; normal driving → none', () => {
    expect(isSliding(car({ vx: 400 }))).toBe(false);
    expect(isSliding(car({ vy: 150 }))).toBe(true); // heading east, moving south
    expect(isSliding(car({ vx: 200, skid: 0.5 }))).toBe(true);
    expect(isSliding(car({ skid: 0.5 }))).toBe(false); // skidding but standing still
  });

  it('counts only near-full lock near top speed as hard cornering', () => {
    expect(cornersHard(car({ vx: 400, steering: 1 }))).toBe(true); // full lock, top speed
    expect(cornersHard(car({ vx: 400, steering: 0.8 }))).toBe(false);
    expect(cornersHard(car({ vx: 300, steering: 1 }))).toBe(false); // full lock, but not fast enough
    expect(cornersHard(car({ vx: -130, steering: 1 }))).toBe(false); // reversing at full lock
    expect(isSliding(car({ vx: 400, steering: 1 }))).toBe(false); // that is not sliding by itself
  });

  /** Drives at `speed` with `lock` for `frames` frames, then straight on; returns the marks laid. */
  function turn(frames: number, { speed = 400, lock = 1, kind }: { speed?: number; lock?: number; kind?: SteeringKind } = {}): number {
    const fx = new Effects(lcg());
    const c = car({ vx: speed });
    if (kind) fx.setSteering(c.id, kind);
    for (let i = 0; i < 60; i++) {
      c.steering = i < frames ? lock : 0;
      c.x += c.vx / 60;
      fx.update([c], 1 / 60);
    }
    return fx.marks.length;
  }

  it('marks only when hard cornering is kept up, not for a quick tap of the steering', () => {
    expect(turn(Math.floor(CORNER_MARKS.digital.hold * 60) - 2)).toBe(0);
    expect(turn(50)).toBeGreaterThan(10);
  });

  it('marks sooner for analog (tilt) steering than for digital keys and buttons', () => {
    // Full lock at 330 px/s: hard enough for tilt, not for keys
    expect(turn(50, { speed: 330, kind: 'digital' })).toBe(0);
    expect(turn(50, { speed: 330, kind: 'analog' })).toBeGreaterThan(10);
    // A short full-lock flick at top speed: marks with tilt, not with a key tap
    const frames = Math.floor(CORNER_MARKS.digital.hold * 60) - 2;
    expect(turn(frames, { kind: 'digital' })).toBe(0);
    expect(turn(frames, { kind: 'analog' })).toBeGreaterThan(0);
  });

  it('treats cars without a known steering kind (AI) as digital', () => {
    expect(turn(50, { speed: 330 })).toBe(0);
    expect(cornersHard(car({ vx: 330, steering: 1 }))).toBe(false);
    expect(cornersHard(car({ vx: 330, steering: 1 }), 'analog')).toBe(true);
  });

  it('measures cornering the same either way, and not from the steering input alone', () => {
    expect(turnAccel(car({ vx: 300, steering: 1 }))).toBeCloseTo(turnAccel(car({ vx: 300, steering: -1 })));
    expect(turnAccel(car({ vx: 0, steering: 1 }))).toBe(0);
  });

  /** Brakes from `speed` for `frames` frames (decelerating like stepCar), then coasts; returns the marks laid. */
  function brake(frames: number, speed = 400): number {
    const fx = new Effects(lcg());
    const c = car({ vx: speed });
    for (let i = 0; i < 60; i++) {
      c.braking = i < frames && c.vx > 0;
      if (c.braking) c.vx = Math.max(c.vx - 600 / 60, 0);
      c.x += c.vx / 60;
      fx.update([c], 1 / 60);
    }
    return fx.marks.length;
  }

  it('marks when braking hard at speed, not for a dab of the brake or braking slowly', () => {
    expect(brakesHard(car({ vx: 400, braking: true }))).toBe(true);
    expect(brakesHard(car({ vx: 400 }))).toBe(false);
    expect(brakesHard(car({ vx: FX.brakeMarkSpeed - 10, braking: true }))).toBe(false);
    expect(brake(30)).toBeGreaterThan(10);
    expect(brake(Math.floor(FX.brakeHold * 60) - 1)).toBe(0);
    expect(brake(30, FX.brakeMarkSpeed)).toBe(0);
  });

  it('counts hard braking as marking, for the skid sound', () => {
    const fx = new Effects(lcg());
    const c = car({ vx: 400, braking: true });
    for (let i = 0; i < 10; i++) {
      c.x += c.vx / 60;
      fx.update([c], 1 / 60);
    }
    expect(fx.isMarking(c.id)).toBe(true);
  });

  it('puts the rear wheels behind the centre, either side', () => {
    const [l, r] = rearWheels(car({ x: 100, y: 50 }));
    expect(l.x).toBeCloseTo(100 + FX.rearAxle);
    expect(r.x).toBeCloseTo(100 + FX.rearAxle);
    expect(Math.abs(l.y - r.y)).toBeCloseTo(2 * FX.wheelTrack);
  });

  it('a sliding car leaves two lines of marks that fade away', () => {
    const fx = new Effects(lcg());
    drive(fx, car({ vx: 200, vy: 150 }), 30);
    expect(fx.marks.length).toBeGreaterThan(10);
    expect(fx.marks.length % 2).toBe(0);
    for (let i = 0; i < FX.markLife * 60 + 1; i++) fx.update([], 1 / 60);
    expect(fx.marks).toHaveLength(0);
  });

  it('a car driving straight leaves none, and a new slide does not connect to the old one', () => {
    const fx = new Effects(lcg());
    const c = car({ vx: 300 });
    drive(fx, c, 30);
    expect(fx.marks).toHaveLength(0);

    c.vy = 150;
    drive(fx, c, 10);
    c.vy = 0;
    drive(fx, c, 30);
    c.vy = 150;
    const before = fx.marks.length;
    fx.update([c], 1 / 60); // first frame of the second slide only remembers the wheels
    expect(fx.marks.length).toBe(before);
  });

  it('bridges a slide that flickers on and off into one unbroken line', () => {
    const fx = new Effects(lcg());
    const c = car({ vx: 200 });
    for (let i = 0; i < 40; i++) {
      c.vy = i % 4 < 2 ? 150 : 0; // sliding every other pair of frames
      c.x += c.vx / 60;
      c.y += c.vy / 60;
      fx.update([c], 1 / 60);
    }
    const left = fx.marks.filter((_, i) => i % 2 === 0);
    for (let i = 1; i < left.length; i++) {
      expect(left[i]!.x1).toBe(left[i - 1]!.x2);
      expect(left[i]!.y1).toBe(left[i - 1]!.y2);
    }
    expect(left.length).toBeGreaterThan(5);
  });

  it('keeps at most maxMarks segments', () => {
    const fx = new Effects(lcg());
    drive(fx, car({ vx: 300, vy: 300 }), 3000);
    expect(fx.marks.length).toBeLessThanOrEqual(FX.maxMarks);
  });
});

describe('boost flame', () => {
  it('burns while boosting and dies down at the end', () => {
    expect(boostFlame(ITEMS.boostDuration).length).toBeGreaterThan(15);
    expect(boostFlame(0.1).length).toBeLessThan(boostFlame(1).length);
    expect(boostFlame(0).length).toBe(0);
  });
});

describe('item boxes', () => {
  it('are hidden while broken and grow back in at the end', () => {
    expect(boxScale(0)).toBe(1);
    expect(boxScale(3)).toBe(0);
    expect(boxScale(BOX_GROW / 2)).toBeCloseTo(0.5);
  });

  it('chime only for the local car', () => {
    const e = { car: 'p', x: 0, y: 0, item: 'boost' as const };
    expect(localPickup([{ ...e, car: 'ai1' }], 'p')).toBeNull();
    expect(localPickup([{ ...e, car: 'ai1' }, e], 'p')).toBe(e);
  });
});

describe('item slot', () => {
  it('shows the held item and its charges, nothing running', () => {
    expect(itemSlot(car({ item: 'bump', charges: 3 }))).toEqual({ kind: 'bump', charges: 3, active: 0 });
  });

  it('shows how much of a running effect is left', () => {
    const view = itemSlot(car({ item: 'bump', charges: 2, bumpTime: ITEMS.bumpDuration / 2 }));
    expect(view).toMatchObject({ kind: 'bump', charges: 2 });
    expect(view.active).toBeCloseTo(0.5);
  });

  it('shows boost and its running time', () => {
    const view = itemSlot(car({ item: 'boost', charges: 1, boostTime: ITEMS.boostDuration / 4 }));
    expect(view).toMatchObject({ kind: 'boost', charges: 1 });
    expect(view.active).toBeCloseTo(0.25);
  });

  it('keeps showing the item while its last charge runs, then empties', () => {
    expect(itemSlot(car({ item: null, charges: 0, bumpTime: 1 }))).toMatchObject({ kind: 'bump', charges: 0 });
    expect(itemSlot(car({ item: null, charges: 0, bumpTime: 0 }))).toEqual({ kind: null, charges: 0, active: 0 });
  });
});

describe('spark effects', () => {
  it('shows an armed spark in the item slot, draining while it waits', () => {
    const view = itemSlot(car({ item: 'spark', charges: 2, sparkTime: ITEMS.sparkDuration / 2 }));
    expect(view).toEqual({ kind: 'spark', charges: 2, active: 0.5 });
  });

  it('crackles in a fixed pattern per frame that changes between frames', () => {
    const a = crackle(3, 6, 18, 34);
    expect(a).toHaveLength(6);
    expect(crackle(3, 6, 18, 34)).toEqual(a);
    expect(crackle(4, 6, 18, 34)).not.toEqual(a);
    for (const bolt of a) {
      const end = bolt[bolt.length - 1]!;
      expect(Math.hypot(end.x / 0.75, end.y)).toBeCloseTo(34, 0);
    }
  });

  it('pops ZAP!, throws electric sparks and shakes the shocked local car', () => {
    const fx = new Effects(lcg());
    expect(fx.addContacts([{ kind: 'spark', from: 'b', to: 'a', x: 50, y: 50 }], 'a')).toBe(true);
    expect(fx.pops.map((p) => p.word)).toEqual([FX.zapWord]);
    expect(fx.sparks.length).toBe(FX.zapSparks);
    expect(fx.sparks.every((s) => s.electric)).toBe(true);
    expect(Math.hypot(fx.shake().x, fx.shake().y)).toBeGreaterThan(0);
    expect(new Effects(lcg()).addContacts([{ kind: 'spark', from: 'b', to: 'c', x: 0, y: 0 }], 'a')).toBe(false);
  });
});

describe('reverse effects', () => {
  it('shows an armed reverse in the item slot, draining while it waits', () => {
    const view = itemSlot(car({ item: 'reverse', charges: 1, reverseTime: ITEMS.reverseDuration / 4 }));
    expect(view).toEqual({ kind: 'reverse', charges: 1, active: 0.25 });
  });

  it('has a drawn steering wheel icon that works as an image URL', () => {
    const svg = ITEM_LOOKS.reverse.svg!;
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
    const url = svgDataUrl(svg);
    expect(url.startsWith('data:image/svg+xml')).toBe(true);
    expect(decodeURIComponent(url.slice(url.indexOf(',') + 1))).toBe(svg);
  });

  it('spins two opposite arrows round an armed car and blinks them at the end', () => {
    const a = reverseArrows(2);
    expect(a).toHaveLength(2);
    expect(a[1]!.start - a[0]!.start).toBeCloseTo(Math.PI);
    expect(reverseArrows(1.9)[0]!.start).toBeGreaterThan(a[0]!.start); // turning on
    expect(reverseArrows(0)).toEqual([]);
    const blink = [0.45, 0.4, 0.35, 0.3, 0.25, 0.2].map((t) => reverseArrows(t).length);
    expect(blink).toContain(0);
    expect(blink).toContain(2);
  });

  it('pops SWAP!, throws purple swirl sparks and shakes the hit local car', () => {
    const fx = new Effects(lcg());
    expect(fx.addContacts([{ kind: 'reverse', from: 'b', to: 'a', x: 50, y: 50 }], 'a')).toBe(true);
    expect(fx.pops.map((p) => p.word)).toEqual([FX.reverseWord]);
    expect(fx.sparks.length).toBe(FX.reverseSparks);
    expect(fx.sparks.every((s) => s.swirl && !s.electric)).toBe(true);
    expect(Math.hypot(fx.shake().x, fx.shake().y)).toBeGreaterThan(0);
  });
});

describe('slow effects', () => {
  it('shows an armed slow in the item slot, draining while it waits', () => {
    const view = itemSlot(car({ item: 'slow', charges: 2, slowTime: ITEMS.slowDuration / 2 }));
    expect(view).toEqual({ kind: 'slow', charges: 2, active: 0.5 });
  });

  it('oozes goo blobs round an armed car, bulging over time and blinking at the end', () => {
    const a = gooBlobs(2);
    expect(a).toHaveLength(7);
    expect(gooBlobs(1.7).map((b) => b.r)).not.toEqual(a.map((b) => b.r));
    expect(gooBlobs(0)).toEqual([]);
    const blink = [0.45, 0.4, 0.35, 0.3, 0.25, 0.2].map((t) => gooBlobs(t).length);
    expect(blink).toContain(0);
    expect(blink).toContain(7);
  });

  it('pops GLOOP!, splats green goo and shakes the hit local car', () => {
    const fx = new Effects(lcg());
    expect(fx.addContacts([{ kind: 'slow', from: 'b', to: 'a', x: 50, y: 50 }], 'a')).toBe(true);
    expect(fx.pops.map((p) => p.word)).toEqual([FX.slowWord]);
    expect(fx.sparks.length).toBe(FX.slowSparks);
    expect(fx.sparks.every((s) => s.goo && !s.swirl && !s.electric)).toBe(true);
    expect(Math.hypot(fx.shake().x, fx.shake().y)).toBeGreaterThan(0);
  });
});

describe('oil and sand patches', () => {
  it('spread out when dropped and fade over their last seconds', () => {
    expect(dropFade(ITEMS.dropLife).scale).toBeLessThan(0.5);
    expect(dropFade(ITEMS.dropLife - DROP_SPREAD).scale).toBe(1);
    expect(dropFade(ITEMS.dropLife / 2)).toEqual({ scale: 1, alpha: 1 });
    expect(dropFade(DROP_DRY / 2).alpha).toBeCloseTo(0.5);
    expect(dropFade(0).alpha).toBe(0);
  });

  it('have a splat outline picked by the seed, within the radius cars hit', () => {
    const a = dropBlobs({ seed: 0.25 });
    expect(dropBlobs({ seed: 0.25 })).toEqual(a);
    expect(dropBlobs({ seed: 0.75 })).not.toEqual(a);
    for (const seed of [0, 0.1, 0.5, 0.9]) {
      for (const b of dropBlobs({ seed })) expect(Math.hypot(b.x, b.y) + b.r).toBeLessThanOrEqual(ITEMS.dropRadius + 3);
    }
  });

  it('sand has a drawn icon; both have a look', () => {
    expect(ITEM_LOOKS.sand.svg).toBe(SAND_SVG);
    expect(ITEM_LOOKS.oil.icon).toBeTruthy();
  });

  const hit = (kind: DropEvent['kind'], car = 'a'): DropEvent => ({ kind, car, x: 50, y: 50, hit: true });

  it.each([['oil', FX.oilWord, FX.oilSparks], ['sand', FX.sandWord, FX.sandSparks]] as const)(
    'driving into %s pops a word, sprays drops and shakes the local car',
    (kind, word, sparks) => {
      const fx = new Effects(lcg());
      expect(fx.addDrops([hit(kind)], 'a')).toBe(true);
      expect(fx.pops.map((p) => p.word)).toEqual([word]);
      expect(fx.sparks).toHaveLength(sparks);
      expect(fx.sparks.every((s) => (kind === 'oil' ? s.oil : s.sand))).toBe(true);
      expect(Math.hypot(fx.shake().x, fx.shake().y)).toBeGreaterThan(0);
    },
  );

  it('another car hitting a patch does not shake the local one; dropping one only splashes a little', () => {
    const fx = new Effects(lcg());
    expect(fx.addDrops([hit('oil', 'b'), { kind: 'sand', car: 'a', x: 0, y: 0, hit: false }], 'a')).toBe(false);
    expect(fx.trauma).toBe(0);
    expect(fx.pops).toHaveLength(1);
    expect(fx.sparks).toHaveLength(FX.oilSparks + FX.dropSparks);
  });

  it('a car bogged down in sand kicks up grains while moving', () => {
    const fx = new Effects(lcg());
    for (let i = 0; i < 30; i++) fx.update([car({ sandedTime: 1, vx: 200 })], 1 / 60);
    expect(fx.sparks.some((s) => s.sand)).toBe(true);
    const still = new Effects(lcg());
    for (let i = 0; i < 30; i++) still.update([car({ sandedTime: 1 })], 1 / 60);
    expect(still.sparks).toEqual([]);
  });
});

describe('express train looks', () => {
  it('has an item look', () => {
    expect(ITEM_LOOKS.train).toMatchObject({ icon: '🚂', duration: ITEMS.trainDuration });
  });

  it('pops CHOO CHOO! on any train hit, however soft', () => {
    expect(popWord('car', 5, true, true)).toBe(FX.trainWord);
    expect(popWord('wall', 500, false, false)).not.toBe(FX.trainWord);
  });

  it('grows the locomotive in over the car and shrinks it back at the end', () => {
    expect(trainMorph(0)).toBe(0);
    expect(trainMorph(ITEMS.trainDuration)).toBe(0);
    expect(trainMorph(ITEMS.trainDuration - 0.05)).toBeGreaterThan(0);
    expect(trainMorph(ITEMS.trainDuration / 2)).toBe(1);
    expect(trainMorph(0.1)).toBeLessThan(1);
  });

  it('shows ALL ABOARD! only for the first moment', () => {
    expect(allAboard(car({ trainTime: ITEMS.trainDuration }))).toBe(true);
    expect(allAboard(car({ trainTime: ITEMS.trainDuration - ALL_ABOARD_TIME - 0.01 }))).toBe(false);
    expect(allAboard(car({ trainTime: 0 }))).toBe(false);
  });

  it('counts a car as boarded only on the tick it turned into a train', () => {
    const cars = [car({ id: 'a', trainTime: ITEMS.trainDuration }), car({ id: 'b', trainTime: ITEMS.trainDuration - 1 / 60 }), car({ id: 'c' })];
    expect(trainsBoarded(cars).map((c) => c.id)).toEqual(['a']);
  });

  it('puffs smoke from a train, none from a car', () => {
    const fx = new Effects(lcg(3));
    for (let i = 0; i < 60; i++) fx.update([car({ id: 'a', trainTime: 2, vx: 600 })], 1 / 60);
    expect(fx.sparks.filter((s) => s.smoke).length).toBeGreaterThan(5);
    const plain = new Effects(lcg(3));
    for (let i = 0; i < 60; i++) plain.update([car({ id: 'a', vx: 300 })], 1 / 60);
    expect(plain.sparks.filter((s) => s.smoke)).toEqual([]);
  });
});
