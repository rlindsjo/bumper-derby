import { describe, expect, it } from 'vitest';
import { AI_BUMP_RANGE, AI_DROP_RANGE, AI_PROFILES, AI_CHARGE_RANGE, aiInput, aiRaceInput, aiWantsBoost, aiWantsBump, aiWantsCharge, aiWantsDrop } from '../src/ai/driver';
import { CAR } from '../src/sim/car';
import { ITEMS, giveItem } from '../src/sim/items';
import { createGame, currentLap, stepGame, TICK_RATE } from '../src/sim/game';
import { parseTrack } from '../src/sim/track';
import { TRACKS } from '../src/tracks/tracks';
import type { CarState } from '../src/sim/types';
import { realSurfaceMasks, track1 } from './helpers';

const track = track1();

describe('AI driver', () => {
  // Plain driving must never lose 5 s; in bump mode a car caught in a melee may lose more
  const cases = TRACKS.flatMap((t) => [
    [t.name, t, false, null, 5],
    [`${t.name} with bump mode`, t, true, null, 10],
    [`${t.name} with boost`, t, true, 'boost', 5],
    [`${t.name} with sparks`, t, true, 'spark', 10],
    [`${t.name} with reverse`, t, true, 'reverse', 10],
    [`${t.name} with slow`, t, true, 'slow', 10],
    [`${t.name} with oil`, t, true, 'oil', 10],
    [`${t.name} with sand`, t, true, 'sand', 10],
  ] as const);
  it.each(cases)('gets a pack of AI cars around two laps of %s without getting stuck', (_name, def, items, startItem, maxStuck) => {
    const track = parseTrack(def.map, realSurfaceMasks());
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const state = createGame(track, ids, { countdown: 0 });
    if (startItem) for (const c of state.cars) (c.item = null), giveItem(c, startItem);
    const profile = (i: number) => AI_PROFILES[i % AI_PROFILES.length]!;
    const lastProgress = new Map(ids.map((id) => [id, { progress: -Infinity, tick: 0 }]));
    const input = (c: CarState, i: number) => (items ? aiRaceInput(track, state, c, profile(i)) : aiInput(track, c, profile(i)));

    for (let t = 0; t < TICK_RATE * 150 && !state.cars.every((c) => currentLap(track, c) > 2); t++) {
      stepGame(track, state, new Map(state.cars.map((c, i) => [c.id, input(c, i)])));
      for (const car of state.cars) {
        const last = lastProgress.get(car.id)!;
        if (car.progress > last.progress + 50) lastProgress.set(car.id, { progress: car.progress, tick: t });
        expect(t - last.tick, `${car.id} stuck at tick ${t}`).toBeLessThan(TICK_RATE * maxStuck);
      }
    }
    for (const car of state.cars) expect(currentLap(track, car), car.id).toBeGreaterThan(2);
  });

  it('reverses out when facing the wrong way at a standstill', () => {
    const car = createGame(track, ['a']).cars[0]!;
    car.angle += Math.PI; // facing backwards
    const input = aiInput(track, car, AI_PROFILES[0]!);
    expect(input.brake).toBe(true);
    expect(input.throttle).toBe(false);
  });

  describe('bump mode', () => {
    /** a on the start straight heading east, b placed relative to it. */
    function pair(dx: number, dy: number) {
      const state = createGame(track, ['a', 'b'], { countdown: 0 });
      state.phase = 'racing';
      const [a, b] = state.cars as [CarState, CarState];
      giveItem(a, 'bump');
      Object.assign(a, { x: 2000, y: track.start.y, angle: 0, vx: 200 }); // catching up on b
      Object.assign(b, { x: 2000 + dx, y: track.start.y + dy, angle: 0 });
      return { state, a, b };
    }

    it('fires at a car right in front', () => {
      const { state, a } = pair(60, 5);
      expect(aiWantsBump(state, a)).toBe(true);
      expect(aiRaceInput(track, state, a, AI_PROFILES[0]!).useItem).toBe(true);
    });

    it('holds fire for a car in front that it is not catching up on', () => {
      const { state, a, b } = pair(60, 0);
      b.vx = a.vx;
      expect(aiWantsBump(state, a)).toBe(false);
    });

    it('holds fire for cars behind, beside or out of range', () => {
      expect(aiWantsBump(pair(-60, 0).state, pair(-60, 0).a)).toBe(false);
      const side = pair(0, 50);
      expect(aiWantsBump(side.state, side.a)).toBe(false);
      const far = pair(AI_BUMP_RANGE + 20, 0);
      expect(aiWantsBump(far.state, far.a)).toBe(false);
    });

    it('holds fire without charges, while already in bump mode, and on the grid', () => {
      const empty = pair(60, 0);
      empty.a.item = null;
      expect(aiWantsBump(empty.state, empty.a)).toBe(false);
      const active = pair(60, 0);
      active.a.bumpTime = 1;
      expect(aiWantsBump(active.state, active.a)).toBe(false);
      const grid = pair(60, 0);
      grid.state.phase = 'countdown';
      expect(aiRaceInput(track, grid.state, grid.a, AI_PROFILES[0]!).useItem).toBeFalsy();
    });
  });

  describe.each(['oil', 'sand'] as const)('drop: %s', (kind) => {
    /** a on the start straight heading east, holding the drop; b placed relative to it, heading east too. */
    function pair(dx: number, dy: number) {
      const state = createGame(track, ['a', 'b'], { countdown: 0 });
      state.phase = 'racing';
      const [a, b] = state.cars as [CarState, CarState];
      giveItem(a, kind);
      Object.assign(a, { x: 2000, y: track.start.y, angle: 0, vx: 300 });
      Object.assign(b, { x: 2000 + dx, y: track.start.y + dy, angle: 0, vx: 300 });
      return { state, a, b };
    }

    it('drops one in front of a car following it', () => {
      const { state, a } = pair(-150, 10);
      expect(aiWantsDrop(state, a)).toBe(true);
      expect(aiRaceInput(track, state, a, AI_PROFILES[0]!).useItem).toBe(true);
    });

    it('holds it for cars in front, beside, out of range or facing the other way', () => {
      const front = pair(150, 0);
      expect(aiWantsDrop(front.state, front.a)).toBe(false);
      const side = pair(-30, 60);
      expect(aiWantsDrop(side.state, side.a)).toBe(false);
      const far = pair(-(AI_DROP_RANGE + 20), 0);
      expect(aiWantsDrop(far.state, far.a)).toBe(false);
      const spun = pair(-150, 0);
      spun.b.angle = Math.PI;
      expect(aiWantsDrop(spun.state, spun.a)).toBe(false);
    });

    it('holds it right after a drop, and without one', () => {
      const gap = pair(-150, 0);
      if (kind === 'oil') gap.a.oilTime = ITEMS.dropGap;
      else gap.a.sandTime = ITEMS.dropGap;
      expect(aiWantsDrop(gap.state, gap.a)).toBe(false);
      const empty = pair(-150, 0);
      empty.a.item = null;
      expect(aiWantsDrop(empty.state, empty.a)).toBe(false);
    });
  });

  describe.each(['spark', 'reverse', 'slow'] as const)('contact charge: %s', (kind) => {
    /** a on the start straight heading east at 100 px/s, holding the charge; b placed relative to it. */
    function pair(dx: number, dy: number, bvx: number) {
      const state = createGame(track, ['a', 'b'], { countdown: 0 });
      state.phase = 'racing';
      const [a, b] = state.cars as [CarState, CarState];
      giveItem(a, kind);
      Object.assign(a, { x: 2000, y: track.start.y, angle: 0, vx: 100, vy: 0 });
      Object.assign(b, { x: 2000 + dx, y: track.start.y + dy, angle: 0, vx: bvx, vy: 0 });
      return { state, a, b };
    }

    it('arms when catching up on a car in front', () => {
      const { state, a } = pair(60, 5, 0);
      expect(aiWantsCharge(state, a)).toBe(true);
      expect(aiRaceInput(track, state, a, AI_PROFILES[0]!).useItem).toBe(true);
    });

    it('arms when a car behind is closing in', () => {
      const { state, a } = pair(-60, 0, 250);
      expect(aiWantsCharge(state, a)).toBe(true);
    });

    it('holds it for cars pulling away, beside or out of range, and while armed', () => {
      expect(aiWantsCharge(pair(60, 0, 200).state, pair(60, 0, 200).a)).toBe(false);
      expect(aiWantsCharge(pair(-60, 0, 0).state, pair(-60, 0, 0).a)).toBe(false);
      const side = pair(0, 50, 0);
      expect(aiWantsCharge(side.state, side.a)).toBe(false);
      const far = pair(AI_CHARGE_RANGE + 20, 0, 0);
      expect(aiWantsCharge(far.state, far.a)).toBe(false);
      const armed = pair(60, 0, 0);
      armed.a[`${kind}Time`] = 1;
      expect(aiWantsCharge(armed.state, armed.a)).toBe(false);
    });
  });

  describe('while reversed', () => {
    /** a on the start straight, pointing `angle` off it, at `speed` px/s. */
    function racer(angle: number, speed: number, reversed: boolean) {
      const state = createGame(track, ['a'], { countdown: 0 });
      state.phase = 'racing';
      const car = state.cars[0]!;
      const { s } = track.centerline.project(track.start.x, track.start.y);
      const p = track.centerline.pointAt(s + 400);
      const a = p.angle + angle;
      Object.assign(car, { x: p.x, y: p.y, s: s + 400, angle: a, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed });
      if (reversed) car.reversedTime = ITEMS.reversedDuration;
      return { state, car };
    }

    it('steers the other way, so the swapped steering still takes it where it wants to go', () => {
      for (const off of [-0.5, 0.5]) {
        const normal = racer(off, 100, false);
        const swapped = racer(off, 100, true);
        const want = aiRaceInput(track, normal.state, normal.car, AI_PROFILES[2]!).steer;
        const sent = aiRaceInput(track, swapped.state, swapped.car, AI_PROFILES[2]!).steer;
        expect(Math.sign(want)).toBe(-Math.sign(off));
        expect(Math.sign(sent)).toBe(-Math.sign(want));
      }
    });

    it('pays for it by driving slower', () => {
      const speed = CAR.maxSpeed * AI_PROFILES[0]!.pace * 0.8;
      const normal = racer(0, speed, false);
      const swapped = racer(0, speed, true);
      expect(aiRaceInput(track, normal.state, normal.car, AI_PROFILES[0]!).throttle).toBe(true);
      expect(aiRaceInput(track, swapped.state, swapped.car, AI_PROFILES[0]!).throttle).toBe(false);
    });

    it('wobbles as the effect runs down', () => {
      const { state, car } = racer(0, 100, true);
      const steers = [3, 2.9, 2.8, 2.7, 2.6].map((t) => ((car.reversedTime = t), aiRaceInput(track, state, car, AI_PROFILES[0]!).steer));
      expect(Math.max(...steers) - Math.min(...steers)).toBeGreaterThan(0.3);
    });

    it('loses time against itself over a stretch of track', () => {
      const drive = (reversed: boolean) => {
        const { state, car } = racer(0, 200, false);
        for (let t = 0; t < TICK_RATE * 2.5; t++) {
          if (reversed && t === 0) car.reversedTime = ITEMS.reversedDuration;
          stepGame(track, state, new Map([['a', aiRaceInput(track, state, car, AI_PROFILES[0]!)]]));
        }
        return car.progress;
      };
      expect(drive(true)).toBeLessThan(drive(false) - 100);
    });
  });

  describe('boost', () => {
    /** a heading east at the start of the start straight, holding boost. */
    function onStraight() {
      const car = createGame(track, ['a'], { countdown: 0 }).cars[0]!;
      car.item = null;
      giveItem(car, 'boost');
      const { s } = track.centerline.project(track.start.x, track.start.y);
      const p = track.centerline.pointAt(s);
      Object.assign(car, { x: p.x, y: p.y, s, angle: p.angle, vx: Math.cos(p.angle) * 300, vy: Math.sin(p.angle) * 300 });
      return car;
    }

    it('boosts on a long straight', () => {
      expect(aiWantsBoost(track, onStraight())).toBe(true);
    });

    it('holds the boost before a bend, when slow, skidding or already boosting', () => {
      // Find a spot just before a bend: the straight ahead is shorter than the boost straight
      const car = onStraight();
      let s = car.s;
      while (aiWantsBoostAt(s)) s += 50;
      expect(aiWantsBoostAt(s)).toBe(false);
      function aiWantsBoostAt(at: number): boolean {
        const p = track.centerline.pointAt(at);
        Object.assign(car, { x: p.x, y: p.y, s: at, angle: p.angle, vx: Math.cos(p.angle) * 300, vy: Math.sin(p.angle) * 300 });
        return aiWantsBoost(track, car);
      }
      expect(aiWantsBoost(track, Object.assign(onStraight(), { vx: 50, vy: 0 }))).toBe(false);
      expect(aiWantsBoost(track, Object.assign(onStraight(), { skid: 0.5 }))).toBe(false);
      expect(aiWantsBoost(track, Object.assign(onStraight(), { boostTime: 1 }))).toBe(false);
    });

    it('only fires the item it holds', () => {
      const state = createGame(track, ['a'], { countdown: 0 });
      state.phase = 'racing';
      const car = onStraight();
      state.cars = [car];
      expect(aiRaceInput(track, state, car, AI_PROFILES[0]!).useItem).toBe(true);
      car.item = 'bump'; // nobody in front to bump
      expect(aiRaceInput(track, state, car, AI_PROFILES[0]!).useItem).toBe(false);
    });
  });
});
