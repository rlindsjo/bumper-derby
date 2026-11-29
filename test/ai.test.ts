import { describe, expect, it } from 'vitest';
import {
  AI_BEND_SLOWDOWN, AI_BOX_CLEAR, AI_BOX_SIGHT, AI_BUMP_RANGE, AI_DROP_RANGE, AI_LANE_LIMIT, AI_MAX_PACE, AI_PASS_GAP, AI_PATCH_CLEAR, AI_PROFILES, AI_CHARGE_RANGE, DIFFICULTIES,
  aiInput, aiLane, gripSpeed, boxDodge, aiRaceInput, aiWantsBoost, aiWantsBump, aiWantsCharge, aiWantsDrop, withDifficulty, type AiProfile,
} from '../src/ai/driver';
import { CAR, baseGrip, topSpeed } from '../src/sim/car';
import { CAR_CLASSES, carClass } from '../src/sim/spec';
import { ITEMS, giveItem } from '../src/sim/items';
import { createGame, currentLap, stepGame, TICK_RATE } from '../src/sim/game';
import { parseTrack } from '../src/sim/track';
import { TRACKS } from '../src/tracks/tracks';
import type { CarState, DropKind, GameState } from '../src/sim/types';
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

  /** a heading east along the start straight at `speed`, `lane` px right of the centerline. */
  function onStraight(ids: string[], lane: number, speed: number) {
    const state = createGame(track, ids, { countdown: 0 });
    state.phase = 'racing';
    const car = state.cars[0]!;
    car.item = null;
    const { s } = track.centerline.project(track.start.x, track.start.y);
    place(car, s + 300, lane, speed);
    return { state, car, s: s + 300 };
  }
  function place(car: CarState, s: number, lane: number, speed: number) {
    const p = track.centerline.pointAt(s);
    Object.assign(car, {
      x: p.x - Math.sin(p.angle) * lane, y: p.y + Math.cos(p.angle) * lane, s, angle: p.angle,
      vx: Math.cos(p.angle) * speed, vy: Math.sin(p.angle) * speed,
    });
  }
  const calm: AiProfile = { ...AI_PROFILES[1]!, lane: 20, aggression: 0 };
  const rammer: AiProfile = { ...calm, aggression: 1 };

  describe('traffic', () => {
    it('keeps its lane on an open road', () => {
      const { state, car } = onStraight(['a'], 20, 300);
      expect(aiLane(track, state, car, calm)).toBe(20);
    });

    it('goes round a slower car in its lane, to the side with room', () => {
      const { state, car, s } = onStraight(['a', 'b'], 20, 300);
      place(state.cars[1]!, s + 120, 30, 150);
      expect(aiLane(track, state, car, calm)).toBe(30 - AI_PASS_GAP);
      place(state.cars[1]!, s + 120, 10, 150);
      expect(aiLane(track, state, car, calm)).toBe(10 + AI_PASS_GAP);
      // Next to the kerb: the only way round is the other side
      place(state.cars[1]!, s + 120, AI_LANE_LIMIT - 10, 150);
      expect(aiLane(track, state, car, { ...calm, lane: AI_LANE_LIMIT - 5 })).toBe(AI_LANE_LIMIT - 10 - AI_PASS_GAP);
    });

    it('ignores cars that are faster, behind, far ahead or in another lane', () => {
      const { state, car, s } = onStraight(['a', 'b'], 20, 300);
      const b = state.cars[1]!;
      for (const [ds, lane, speed] of [[120, 20, 320], [-60, 20, 0], [400, 20, 0], [120, -60, 0]] as const) {
        place(b, s + ds, lane, speed);
        expect(aiLane(track, state, car, calm)).toBe(20);
      }
    });

    it('rams it instead when aggressive or holding something to hit it with', () => {
      const { state, car, s } = onStraight(['a', 'b'], 20, 300);
      place(state.cars[1]!, s + 120, 30, 150);
      expect(aiLane(track, state, car, rammer)).toBeCloseTo(30);
      giveItem(car, 'spark');
      expect(aiLane(track, state, car, calm)).toBeCloseTo(30);
    });

    it('overtakes a slow car rather than following it', () => {
      const { state, car, s } = onStraight(['a', 'b'], 20, 300);
      const b = state.cars[1]!;
      place(b, s + 150, 20, 120);
      for (let t = 0; t < TICK_RATE * 2; t++) {
        const slow = aiInput(track, b, { ...calm, pace: 0.25 });
        stepGame(track, state, new Map([['a', aiRaceInput(track, state, car, calm)], ['b', slow]]));
      }
      expect(car.progress).toBeGreaterThan(b.progress + 50);
      expect(state.bumps.length).toBe(0);
    });
  });

  describe('difficulty', () => {
    it('drives faster and spots patches sooner when harder, never flat out', () => {
      for (const p of AI_PROFILES) {
        const [easy, normal, hard] = DIFFICULTIES.map((d) => withDifficulty(p, d)) as [AiProfile, AiProfile, AiProfile];
        expect(normal).toEqual(p);
        expect(easy.pace).toBeLessThan(normal.pace);
        expect(hard.pace).toBeGreaterThan(normal.pace);
        expect(hard.pace).toBeLessThanOrEqual(AI_MAX_PACE);
        expect(easy.patchSight).toBeLessThan(hard.patchSight);
      }
    });

    it('gets a hard pack round two laps of every track', () => {
      for (const def of TRACKS) {
        const t = parseTrack(def.map, realSurfaceMasks());
        const state = createGame(t, ['a', 'b', 'c', 'd'], { countdown: 0 });
        const profiles = state.cars.map((_, i) => withDifficulty(AI_PROFILES[i]!, 'hard'));
        for (let tick = 0; tick < TICK_RATE * 150 && !state.cars.every((c) => currentLap(t, c) > 2); tick++) {
          stepGame(t, state, new Map(state.cars.map((c, i) => [c.id, aiRaceInput(t, state, c, profiles[i]!)])));
        }
        for (const car of state.cars) expect(currentLap(t, car), `${def.name} ${car.id}`).toBeGreaterThan(2);
      }
    });
  });

  describe.each(['oil', 'sand'] as const)('patches: %s', (kind: DropKind) => {
    function withPatch(ahead: number, offset: number) {
      const { state, car, s } = onStraight(['a'], 20, 300);
      const p = track.centerline.pointAt(s + ahead);
      state.drops.push({ kind, x: p.x - Math.sin(p.angle) * offset, y: p.y + Math.cos(p.angle) * offset, life: 30, owner: 'x', seed: 0 });
      return { state, car };
    }
    const hits = (state: GameState) => state.dropEvents.filter((e) => e.hit).length;

    it('steers round a patch in its lane', () => {
      const { state, car } = withPatch(200, 25);
      const lane = aiLane(track, state, car, calm);
      expect(Math.abs(lane - 25)).toBeGreaterThanOrEqual(AI_PATCH_CLEAR - 1e-9);
      expect(lane).toBeLessThan(25); // on the side it is already on (it is left of the patch)
    });

    it('ignores patches beside its lane, behind it, too close, or beyond its sight', () => {
      expect(aiLane(track, withPatch(200, 90).state, withPatch(200, 90).car, calm)).toBe(20);
      expect(aiLane(track, withPatch(-100, 20).state, withPatch(-100, 20).car, calm)).toBe(20);
      expect(aiLane(track, withPatch(10, 20).state, withPatch(10, 20).car, calm)).toBe(20);
      const far = withPatch(calm.patchSight + 50, 20);
      expect(aiLane(track, far.state, far.car, calm)).toBe(20);
      const blind = withPatch(200, 20);
      expect(aiLane(track, blind.state, blind.car, { ...calm, patchSight: 0 })).toBe(20);
    });

    it('misses a patch it sees in time, and drives into it when it does not look', () => {
      const drive = (profile: AiProfile) => {
        const { state, car } = withPatch(250, 20);
        let hit = 0;
        for (let t = 0; t < TICK_RATE * 1.5; t++) {
          stepGame(track, state, new Map([['a', aiRaceInput(track, state, car, profile)]]));
          hit += hits(state);
        }
        return hit;
      };
      expect(drive(calm)).toBe(0);
      expect(drive({ ...calm, patchSight: 0 })).toBe(1);
    });
  });

  describe('item boxes', () => {
    /** a on the start straight in lane 20, with one row of boxes `ahead` px on at `lanes` (broken ones respawning for `broken` s). */
    function withRow(ahead: number, lanes: readonly number[] = ITEMS.boxLanes, broken: Record<number, number> = {}) {
      const { state, car, s } = onStraight(['a'], 20, 300);
      const p = track.centerline.pointAt(s + ahead);
      state.itemBoxes = lanes.map((l) => ({ x: p.x - Math.sin(p.angle) * l, y: p.y + Math.cos(p.angle) * l, respawn: broken[l] ?? 0 }));
      return { state, car };
    }
    const lane = (w: ReturnType<typeof withRow>, profile = calm) => aiLane(track, w.state, w.car, profile);

    it('drives through boxes with an empty slot', () => {
      expect(lane(withRow(200))).toBe(20);
    });

    it('holding an item, goes round the end of the row, on the side nearer its lane', () => {
      const w = withRow(200);
      giveItem(w.car, 'boost');
      expect(lane(w)).toBeCloseTo(75 + AI_BOX_CLEAR);
      const left = withRow(200);
      giveItem(left.car, 'boost');
      expect(lane(left, { ...calm, lane: -40 })).toBeCloseTo(-75 - AI_BOX_CLEAR);
    });

    it('takes the gap of a broken box, unless it is back before the car gets there', () => {
      // Lane 20 runs into the box at 25; with the one at -25 broken the gap is from -75 to 25
      const w = withRow(200, ITEMS.boxLanes, { [-25]: 3 });
      giveItem(w.car, 'oil');
      expect(lane(w)).toBeCloseTo(25 - AI_BOX_CLEAR);
      const soon = withRow(200, ITEMS.boxLanes, { [-25]: 0.2 }); // 200 px at 300 px/s: back in time
      giveItem(soon.car, 'oil');
      expect(lane(soon)).toBeCloseTo(75 + AI_BOX_CLEAR);
    });

    it('keeps its lane when it already misses the row, or the row is behind, beyond sight or out of sight', () => {
      const miss = withRow(200, [-75, -25]);
      giveItem(miss.car, 'bump');
      expect(lane(miss)).toBe(20); // 45 px from the box at -25: clear
      for (const ahead of [-80, calm.patchSight * AI_BOX_SIGHT + 50]) {
        const w = withRow(ahead);
        giveItem(w.car, 'bump');
        expect(lane(w)).toBe(20);
      }
      const blind = withRow(200);
      giveItem(blind.car, 'bump');
      expect(lane(blind, { ...calm, patchSight: 0 })).toBe(20);
    });

    it('takes the box after all when nothing clears the row', () => {
      // Boxes every 50 px from kerb to kerb
      const lanes = Array.from({ length: 7 }, (_, i) => -150 + 50 * i);
      const w = withRow(200, lanes);
      giveItem(w.car, 'boost');
      expect(boxDodge(track, w.state, w.car, 20, calm.patchSight * AI_BOX_SIGHT)).toBe(20);
    });

    it('keeps its item driving past a row it sees in time, and loses it when it does not look', () => {
      const drive = (profile: AiProfile) => {
        const w = withRow(calm.patchSight * AI_BOX_SIGHT - 20);
        giveItem(w.car, 'bump');
        w.car.charges = 1;
        for (let t = 0; t < TICK_RATE * 3; t++) stepGame(track, w.state, new Map([['a', aiRaceInput(track, w.state, w.car, profile)]]));
        return w.car;
      };
      expect(drive(calm)).toMatchObject({ item: 'bump', charges: 1 });
      expect(drive({ ...calm, patchSight: 0 }).charges).not.toBe(1);
    });
  });
});

describe('AI in differently built cars', () => {
  const spec = (id: string) => carClass(id).spec;

  it('knows its tyres hold a heavy car less in a bend', () => {
    const [stock, heavy] = createGame(track, ['a', 'b'], { specs: { b: spec('heavy') } }).cars as [CarState, CarState];
    expect(gripSpeed(stock, 0)).toBe(Infinity);
    expect(gripSpeed(heavy, 1 / 200)).toBeLessThan(gripSpeed(stock, 1 / 200));
    // Holding a bend at gripSpeed needs exactly the car's grip
    expect(gripSpeed(heavy, 1 / 200) ** 2 / 200).toBeCloseTo(baseGrip(heavy), 6);
  });

  it('drives its car at the car’s own top speed on a straight', () => {
    for (const c of CAR_CLASSES) {
      const car = createGame(track, ['a'], { specs: { a: c.spec } }).cars[0]!;
      Object.assign(car, { x: 1000, y: track.start.y, angle: 0, s: track.centerline.project(1000, track.start.y).s });
      car.vx = topSpeed(car) * AI_PROFILES[2]!.pace * 0.99;
      expect(aiInput(track, car, AI_PROFILES[2]!).throttle, c.id).toBe(true);
      car.vx = topSpeed(car) * AI_PROFILES[2]!.pace * 1.01;
      expect(aiInput(track, car, AI_PROFILES[2]!).throttle, c.id).toBe(false);
    }
  });

  it.each(CAR_CLASSES.map((c) => [c.id, c.spec] as const))('gets a full grid of %s cars round two laps of every track at hard', (_id, s) => {
    for (const def of TRACKS) {
      const t = parseTrack(def.map, realSurfaceMasks());
      const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
      const state = createGame(t, ids, { countdown: 0, specs: Object.fromEntries(ids.map((id) => [id, s])) });
      const profiles = ids.map((_, i) => withDifficulty(AI_PROFILES[i % AI_PROFILES.length]!, 'hard'));
      for (let tick = 0; tick < TICK_RATE * 150 && !state.cars.every((c) => currentLap(t, c) > 2); tick++) {
        stepGame(t, state, new Map(state.cars.map((c, i) => [c.id, aiRaceInput(t, state, c, profiles[i]!)])));
      }
      for (const car of state.cars) expect(currentLap(t, car), `${def.name} ${car.id}`).toBeGreaterThan(2);
    }
  }, 60_000);
});

describe('AI boosting through bends', () => {
  it('slows for a bend from the boost speed, so it keeps the boost going where it used to', () => {
    // A boosting stock car at full pace in a full bend aims for (1 − AI_BEND_SLOWDOWN) of boost speed
    // and brakes only 80 px/s above that: just over that bend speed, it must never brake.
    const profile: AiProfile = { ...AI_PROFILES[2]!, pace: 1, lane: 0 };
    const speed = CAR.boostMaxSpeed * (1 - AI_BEND_SLOWDOWN) + 60;
    const car = createGame(track, ['a']).cars[0]!;
    giveItem(car, 'boost');
    car.boostTime = 1;
    for (let s = 0; s < track.centerline.length; s += 40) {
      const p = track.centerline.pointAt(s);
      Object.assign(car, { x: p.x, y: p.y, angle: p.angle, s, vx: Math.cos(p.angle) * speed, vy: Math.sin(p.angle) * speed });
      expect(aiInput(track, car, profile).brake, `s = ${s}`).toBe(false);
    }
  });
});
