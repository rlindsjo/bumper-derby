import { CAR, baseGrip, topSpeed, turnRate } from '../sim/car';
import { BOX_REACH, ITEMS, canDrop, effectTime, inBumpMode, isBoosting, isReversed, isTrain } from '../sim/items';
import { BODY } from '../sim/collisions';
import { CELL_SIZE, isOnRoad, type Track } from '../sim/track';
import { NO_INPUT, forwardSpeed, type CarState, type ContactKind, type DriverInput, type GameState } from '../sim/types';

/** Per-AI personality, so the computer cars don't all drive in single file. */
export interface AiProfile {
  /** Preferred sideways position on the road, px from the centerline (positive = right). */
  lane: number;
  /** Fraction of max speed it is willing to drive (0..1). */
  pace: number;
  /** How far ahead it aims, in px at full speed. */
  lookAhead: number;
  /**
   * 0..1: from `AI_RAM_AGGRESSION` up it rams a slower car in its lane instead of going
   * round it (every AI rams when it holds bump mode or a contact charge).
   */
  aggression: number;
  /**
   * How far ahead (px along the track) it spots oil and sand patches in its way; rows of item
   * boxes (holding an item it wants to keep) `AI_BOX_SIGHT` times as far. 0 = never.
   */
  patchSight: number;
}

export const AI_PROFILES: readonly AiProfile[] = [
  { lane: -45, pace: 0.82, lookAhead: 170, aggression: 0.8, patchSight: 260 },
  { lane: 40, pace: 0.9, lookAhead: 200, aggression: 0.2, patchSight: 320 },
  { lane: 0, pace: 0.86, lookAhead: 185, aggression: 0.3, patchSight: 300 },
  { lane: 20, pace: 0.84, lookAhead: 175, aggression: 0.6, patchSight: 220 },
  { lane: -25, pace: 0.88, lookAhead: 195, aggression: 0.1, patchSight: 340 },
  { lane: 55, pace: 0.83, lookAhead: 165, aggression: 0.9, patchSight: 180 },
  { lane: -55, pace: 0.87, lookAhead: 210, aggression: 0.4, patchSight: 280 },
];

export type Difficulty = 'easy' | 'normal' | 'hard';
export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'normal', 'hard'];

/** Per difficulty: pace and patch sight are scaled by these (pace capped at `AI_MAX_PACE`). */
export const DIFFICULTY: Readonly<Record<Difficulty, { pace: number; patchSight: number }>> = {
  easy: { pace: 0.88, patchSight: 0.5 },
  normal: { pace: 1, patchSight: 1 },
  hard: { pace: 1.08, patchSight: 1.3 },
};
/** No difficulty makes an AI drive flat out everywhere (it still has to make the bends). */
export const AI_MAX_PACE = 0.97;

/** A profile tuned for a difficulty: faster and more watchful when harder. */
export function withDifficulty(profile: AiProfile, difficulty: Difficulty): AiProfile {
  const d = DIFFICULTY[difficulty];
  return { ...profile, pace: Math.min(profile.pace * d.pace, AI_MAX_PACE), patchSight: profile.patchSight * d.patchSight };
}

/** Lanes the AI picks stay within this distance (px) of the centerline (the road is `CELL_SIZE` wide). */
export const AI_LANE_LIMIT = CELL_SIZE / 2 - 45;
/** A car up to this far ahead (px along the track)... */
export const AI_TRAFFIC_RANGE = 220;
/** ...and less than this far sideways from the AI's lane is in its way... */
export const AI_TRAFFIC_WIDTH = 40;
/** ...when the AI is catching up on it at least this fast (px/s). */
export const AI_TRAFFIC_CLOSING = 30;
/** Going round a car, the AI takes a lane this far (px) to its side. */
export const AI_PASS_GAP = 50;
/** Profiles at least this aggressive ram a slower car in their lane instead of passing it. */
export const AI_RAM_AGGRESSION = 0.5;
/** A patch closer than this (px along the track) is too late to dodge. */
export const AI_PATCH_MIN = 25;
/** The AI keeps its centre this far (px) sideways from a patch it dodges. */
export const AI_PATCH_CLEAR = ITEMS.dropRadius + BODY.radius / 2 + BODY.radius + 12;

/** Keeping an item, the AI keeps its centre this far (px) sideways from every box in a row. */
export const AI_BOX_CLEAR = BOX_REACH + 4;
/**
 * It sees rows of boxes this many times further ahead than patches: they stand where they
 * always do, and going round a row takes a wider move than dodging a patch.
 */
export const AI_BOX_SIGHT = 2;

/** Sideways offset (px, positive = right of travel) of a point from the centerline at `s`. */
function offsetAt(track: Track, x: number, y: number, s: number): number {
  const p = track.centerline.pointAt(s);
  return -(x - p.x) * Math.sin(p.angle) + (y - p.y) * Math.cos(p.angle);
}

const clampLane = (lane: number) => Math.max(-AI_LANE_LIMIT, Math.min(lane, AI_LANE_LIMIT));

/**
 * Lane to step out to so that its centre stays `gap` px sideways from `offset`: the side
 * nearer `lane`, unless that runs off the road.
 */
function sidestep(lane: number, offset: number, gap: number): number {
  const sides = lane >= offset ? [offset + gap, offset - gap] : [offset - gap, offset + gap];
  return sides.find((l) => Math.abs(l) <= AI_LANE_LIMIT) ?? clampLane(sides[0]!);
}

/**
 * The lane that takes the car past the next row of item boxes ahead without touching one,
 * nearest to `lane`: through the gap of a broken box or round the end of the row, kept on
 * the road. Boxes that will be back by the time it gets there count as there. `lane` itself
 * when no row is in sight or nothing clears the row (then it takes the box after all).
 */
export function boxDodge(track: Track, state: GameState, car: CarState, lane: number, sight: number): number {
  const line = track.centerline;
  const speed = Math.max(forwardSpeed(car), 1);
  // Up to the row and until it is passed: dropping the dodge alongside it would steer into a box
  const ahead = state.itemBoxes
    .map((box) => {
      const p = line.project(box.x, box.y, car.s, sight + CELL_SIZE);
      const d = line.delta(car.s, p.s);
      return { d, offset: p.offset, s: p.s, there: box.respawn <= d / speed };
    })
    .filter((b) => b.d > -AI_BOX_CLEAR && b.d <= sight);
  if (ahead.length === 0) return lane;
  const first = Math.min(...ahead.map((b) => b.d));
  const row = ahead.filter((b) => b.d - first < 2 * ITEMS.boxRadius);
  const live = row.filter((b) => b.there).map((b) => b.offset);
  if (live.length === 0) return lane;

  const at = line.pointAt(row[0]!.s);
  const onRoad = (offset: number) => isOnRoad(track, at.x - Math.sin(at.angle) * offset, at.y + Math.cos(at.angle) * offset);
  const candidates = [lane, ...row.filter((b) => !b.there).map((b) => b.offset), ...live.flatMap((o) => [o - AI_BOX_CLEAR, o + AI_BOX_CLEAR])];
  const clear = candidates.filter(
    (c) => live.every((o) => Math.abs(c - o) >= AI_BOX_CLEAR - 1e-6) && onRoad(c - BODY.radius) && onRoad(c + BODY.radius),
  );
  if (clear.length === 0) return lane;
  return clear.reduce((best, c) => (Math.abs(c - lane) < Math.abs(best - lane) ? c : best));
}

/** True when the AI should ram the car in front rather than go round it. */
export function aiRams(car: CarState, profile: AiProfile): boolean {
  if (car.item === 'bump' || ITEMS.contactKinds.includes(car.item as ContactKind)) return true;
  return profile.aggression >= AI_RAM_AGGRESSION;
}

/**
 * The lane (px from the centerline) the AI drives in this tick: its own one, unless a slower
 * car is in the way (it goes round it, or lines up to ram it when aggressive or armed), it
 * holds an item and a row of item boxes lies ahead (a box would replace the item, so it goes
 * round them, see `boxDodge`) or an oil or sand patch lies ahead in its lane (it steers round
 * the nearest one it can see; a patch beats a box).
 * Pure, like everything in the AI.
 */
export function aiLane(track: Track, state: GameState, car: CarState, profile: AiProfile): number {
  const line = track.centerline;
  let lane = profile.lane;

  // Traffic: the nearest slower car ahead in its lane
  let blocker: { d: number; offset: number } | null = null;
  for (const other of state.cars) {
    if (other === car) continue;
    const d = line.delta(car.s, other.s);
    if (d <= 0 || d > AI_TRAFFIC_RANGE || (blocker && d > blocker.d)) continue;
    const offset = offsetAt(track, other.x, other.y, other.s);
    if (Math.abs(offset - lane) >= AI_TRAFFIC_WIDTH) continue;
    const p = line.pointAt(car.s);
    const closing = (car.vx - other.vx) * Math.cos(p.angle) + (car.vy - other.vy) * Math.sin(p.angle);
    if (closing < AI_TRAFFIC_CLOSING) continue;
    blocker = { d, offset };
  }
  if (blocker) lane = aiRams(car, profile) ? clampLane(blocker.offset) : sidestep(lane, blocker.offset, AI_PASS_GAP);

  // Item boxes: holding something, keep it
  if (car.item !== null && profile.patchSight > 0) lane = boxDodge(track, state, car, lane, profile.patchSight * AI_BOX_SIGHT);

  // Patches: dodge the nearest one in the way (a later one is dealt with once this is passed)
  let patch: { d: number; offset: number } | null = null;
  if (profile.patchSight > 0) {
    for (const drop of state.drops) {
      const p = line.project(drop.x, drop.y, car.s, profile.patchSight + CELL_SIZE);
      const d = line.delta(car.s, p.s);
      if (d < AI_PATCH_MIN || d > profile.patchSight || (patch && d > patch.d)) continue;
      if (Math.abs(p.offset - lane) >= AI_PATCH_CLEAR) continue;
      patch = { d, offset: p.offset };
    }
  }
  if (patch) lane = sidestep(lane, patch.offset, AI_PATCH_CLEAR);
  return lane;
}

/** In a full bend (90° within 300 px) the AI in a stock car slows by this share of its pace. */
export const AI_BEND_SLOWDOWN = 0.45;

/**
 * Fastest (px/s) the car's tyres hold it round a bend of this curvature (rad/px, 1 / radius):
 * a bend needs speed² × curvature of grip. Infinite on a straight.
 */
export function gripSpeed(car: CarState, curvature: number): number {
  return curvature > 0 ? Math.sqrt(baseGrip(car) / curvature) : Infinity;
}

/**
 * Pure function of track and car state (no hidden state), so every peer computes the
 * same AI input. Steers towards a point ahead on the centerline (shifted to its lane)
 * and slows down for upcoming bends.
 */
export function aiInput(track: Track, car: CarState, profile: AiProfile): DriverInput {
  const line = track.centerline;
  const speed = forwardSpeed(car);

  // Aim point: further ahead when faster, shifted sideways to the preferred lane
  const ahead = 60 + profile.lookAhead * Math.max(0, speed / CAR.maxSpeed); // px at stock top speed, whatever the car
  const p = line.pointAt(car.s + ahead);
  const tx = p.x - Math.sin(p.angle) * profile.lane;
  const ty = p.y + Math.cos(p.angle) * profile.lane;
  const wanted = Math.atan2(ty - car.y, tx - car.x);
  const diff = Math.atan2(Math.sin(wanted - car.angle), Math.cos(wanted - car.angle));

  // Stuck facing the wrong way (e.g. after a bump into a wall): reverse out of it
  if (Math.abs(diff) > 1.8 && speed < 80) {
    return { throttle: false, brake: true, steer: -Math.sign(diff) };
  }

  // Slow down for bends: how much the track turns over the next stretch, and how sharply (rad/px)
  let bend = 0;
  let curvature = 0;
  for (const d of [150, 300]) {
    const a = line.pointAt(car.s + d).angle - line.pointAt(car.s).angle;
    const turn = Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
    bend = Math.max(bend, turn);
    curvature = Math.max(curvature, turn / d);
  }
  // While boosting it rides the boost (still slowing for bends, at the higher speed). Else in a
  // full bend it slows to the stock car's bend speed (whatever its own top speed), scaled by how
  // well its car turns. Never faster than its tyres hold in the bend (v² × curvature ≤ grip).
  const boosting = isBoosting(car);
  const top = boosting ? CAR.boostMaxSpeed : topSpeed(car) * profile.pace;
  const base = boosting ? top : CAR.maxSpeed * profile.pace;
  const bendSpeed = Math.min(base * (1 - AI_BEND_SLOWDOWN) * turnRate(car) / CAR.turnRate, top);
  const target = Math.min(top - (top - bendSpeed) * Math.min(bend / (Math.PI / 2), 1), gripSpeed(car, curvature));

  return {
    throttle: speed < target,
    brake: speed > target + 80,
    steer: Math.max(-1, Math.min(diff * 2.5, 1)),
  };
}

/** When the AI fires bump mode: another car this close (px, centre to centre)... */
export const AI_BUMP_RANGE = 110;
/** ...within this angle (rad) of straight ahead... */
export const AI_BUMP_CONE = 0.35;
/** ...and closing in on it at least this fast (px/s), so a hit is coming. */
export const AI_BUMP_CLOSING = 40;

/** True when the AI should fire a bump mode charge: it has one and is about to hit a car in front. */
export function aiWantsBump(state: GameState, car: CarState): boolean {
  if (car.item !== 'bump' || inBumpMode(car)) return false;
  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  return state.cars.some((other) => {
    if (other === car) return false;
    const dx = other.x - car.x;
    const dy = other.y - car.y;
    const dist = Math.hypot(dx, dy);
    if (!(dist < AI_BUMP_RANGE && dist > 0 && (dx * fx + dy * fy) / dist > Math.cos(AI_BUMP_CONE))) return false;
    const closing = ((car.vx - other.vx) * dx + (car.vy - other.vy) * dy) / dist;
    return closing >= AI_BUMP_CLOSING;
  });
}

/** When the AI arms a contact charge (spark, reverse, slow): another car this close (px, centre to centre)... */
export const AI_CHARGE_RANGE = 90;
/** ...within this angle (rad) of straight ahead or straight behind... */
export const AI_CHARGE_CONE = 0.5;

/**
 * True when the AI should arm a contact charge (spark, reverse, slow): it holds one and a car
 * right in front or right behind is closing in (attack and defence alike).
 */
export function aiWantsCharge(state: GameState, car: CarState): boolean {
  const kind = car.item;
  if (kind === null || !ITEMS.contactKinds.includes(kind as ContactKind) || effectTime(car, kind) > 0) return false;
  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  return state.cars.some((other) => {
    if (other === car) return false;
    const dx = other.x - car.x;
    const dy = other.y - car.y;
    const dist = Math.hypot(dx, dy);
    if (!(dist < AI_CHARGE_RANGE && dist > 0 && Math.abs(dx * fx + dy * fy) / dist > Math.cos(AI_CHARGE_CONE))) return false;
    const closing = ((car.vx - other.vx) * dx + (car.vy - other.vy) * dy) / dist;
    return closing >= AI_BUMP_CLOSING;
  });
}

/** When the AI drops oil or sand: another car following within this distance (px, centre to centre)... */
export const AI_DROP_RANGE = 260;
/** ...within this angle (rad) of straight behind, so it is on the AI's line and will drive into it. */
export const AI_DROP_CONE = 0.35;

/** True when the AI should drop an oil or sand patch: it holds one and a car is right behind it, following. */
export function aiWantsDrop(state: GameState, car: CarState): boolean {
  if (!canDrop(car)) return false;
  const bx = -Math.cos(car.angle);
  const by = -Math.sin(car.angle);
  return state.cars.some((other) => {
    if (other === car) return false;
    const dx = other.x - car.x;
    const dy = other.y - car.y;
    const dist = Math.hypot(dx, dy);
    if (!(dist < AI_DROP_RANGE && dist > 0 && (dx * bx + dy * by) / dist > Math.cos(AI_DROP_CONE))) return false;
    // Heading the same way, not one it has spun round to face
    return Math.cos(other.angle - car.angle) > 0.5;
  });
}

/** The AI boosts only when the track runs (nearly) straight this far ahead (px)... */
export const AI_BOOST_STRAIGHT = 600;
/** ...turning by no more than this (rad) anywhere along it... */
export const AI_BOOST_MAX_BEND = 0.3;
/** ...and once it is already rolling, on the road and not skidding. */
export const AI_BOOST_MIN_SPEED = 150;

/** True when the AI should fire a boost charge: it holds boost and a long straight lies ahead. */
export function aiWantsBoost(track: Track, car: CarState): boolean {
  if (car.item !== 'boost' || isBoosting(car) || !car.onRoad || car.skid > 0) return false;
  if (forwardSpeed(car) < AI_BOOST_MIN_SPEED) return false;
  const line = track.centerline;
  const here = line.pointAt(car.s).angle;
  for (let d = 100; d <= AI_BOOST_STRAIGHT; d += 100) {
    const a = line.pointAt(car.s + d).angle - here;
    if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) > AI_BOOST_MAX_BEND) return false;
  }
  // Pointing roughly along the track, not across it after a bump
  const off = car.angle - here;
  return Math.cos(off) > Math.cos(AI_BOOST_MAX_BEND);
}

/** True when the AI should board its express train: straight away (it only gets one when behind). */
export function aiWantsTrain(car: CarState): boolean {
  return car.item === 'train' && !isTrain(car);
}

/** While reversed, the AI drives at this share of its usual pace... */
export const AI_REVERSED_PACE = 0.6;
/** ...and its steering wobbles by up to this much (it is having to think about every turn). */
export const AI_REVERSED_WOBBLE = 0.5;

/**
 * `aiInput` that also follows the race: waits on the grid until GO (so it never jump-starts),
 * picks its lane round traffic, item boxes (when holding an item) and patches (`aiLane`),
 * boards an express train at once, fires bump mode at cars right in front of it, arms sparks, reverse and slow charges when a car
 * is closing in from either end, drops oil and sand in front of a car following it and boosts on
 * long straights.
 *
 * With left and right swapped (reverse), the AI knows it and steers the other way, which
 * would make it immune; instead it pays like a careful human: slower and wobbly.
 */
export function aiRaceInput(track: Track, state: GameState, car: CarState, profile: AiProfile): DriverInput {
  if (state.phase === 'countdown') return NO_INPUT;
  const reversed = isReversed(car);
  const lane = aiLane(track, state, car, profile);
  const drive = aiInput(track, car, { ...profile, lane, pace: reversed ? profile.pace * AI_REVERSED_PACE : profile.pace });
  if (reversed) {
    // A wobble from the time left: pure, so every peer computes the same
    const wobble = AI_REVERSED_WOBBLE * Math.sin(car.reversedTime * 11);
    drive.steer = -Math.max(-1, Math.min(drive.steer + wobble, 1));
  }
  let useItem = false;
  switch (car.item) {
    case 'bump':
      useItem = aiWantsBump(state, car);
      break;
    case 'boost':
      useItem = aiWantsBoost(track, car);
      break;
    case 'spark':
    case 'reverse':
    case 'slow':
      useItem = aiWantsCharge(state, car);
      break;
    case 'oil':
    case 'sand':
      useItem = aiWantsDrop(state, car);
      break;
    case 'train':
      useItem = aiWantsTrain(car);
      break;
  }
  return { ...drive, useItem };
}
