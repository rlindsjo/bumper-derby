import { CAR } from '../sim/car';
import { ITEMS, canDrop, effectTime, inBumpMode, isBoosting, isReversed } from '../sim/items';
import type { Track } from '../sim/track';
import { NO_INPUT, forwardSpeed, type CarState, type ContactKind, type DriverInput, type GameState } from '../sim/types';

/** Per-AI personality, so the computer cars don't all drive in single file. */
export interface AiProfile {
  /** Preferred sideways position on the road, px from the centerline (positive = right). */
  lane: number;
  /** Fraction of max speed it is willing to drive (0..1). */
  pace: number;
  /** How far ahead it aims, in px at full speed. */
  lookAhead: number;
}

export const AI_PROFILES: readonly AiProfile[] = [
  { lane: -45, pace: 0.82, lookAhead: 170 },
  { lane: 40, pace: 0.9, lookAhead: 200 },
  { lane: 0, pace: 0.86, lookAhead: 185 },
  { lane: 20, pace: 0.84, lookAhead: 175 },
  { lane: -25, pace: 0.88, lookAhead: 195 },
  { lane: 55, pace: 0.83, lookAhead: 165 },
  { lane: -55, pace: 0.87, lookAhead: 210 },
];

/**
 * Pure function of track and car state (no hidden state), so every peer computes the
 * same AI input. Steers towards a point ahead on the centerline (shifted to its lane)
 * and slows down for upcoming bends.
 */
export function aiInput(track: Track, car: CarState, profile: AiProfile): DriverInput {
  const line = track.centerline;
  const speed = forwardSpeed(car);

  // Aim point: further ahead when faster, shifted sideways to the preferred lane
  const ahead = 60 + profile.lookAhead * Math.max(0, speed / CAR.maxSpeed);
  const p = line.pointAt(car.s + ahead);
  const tx = p.x - Math.sin(p.angle) * profile.lane;
  const ty = p.y + Math.cos(p.angle) * profile.lane;
  const wanted = Math.atan2(ty - car.y, tx - car.x);
  const diff = Math.atan2(Math.sin(wanted - car.angle), Math.cos(wanted - car.angle));

  // Stuck facing the wrong way (e.g. after a bump into a wall): reverse out of it
  if (Math.abs(diff) > 1.8 && speed < 80) {
    return { throttle: false, brake: true, steer: -Math.sign(diff) };
  }

  // Slow down for bends: how much the track turns over the next stretch
  let bend = 0;
  for (const d of [150, 300]) {
    const a = line.pointAt(car.s + d).angle - line.pointAt(car.s).angle;
    bend = Math.max(bend, Math.abs(Math.atan2(Math.sin(a), Math.cos(a))));
  }
  // While boosting it rides the boost (still slowing for bends, at the higher speed)
  const top = isBoosting(car) ? CAR.boostMaxSpeed : CAR.maxSpeed * profile.pace;
  const target = top * (1 - 0.45 * Math.min(bend / (Math.PI / 2), 1));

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

/** While reversed, the AI drives at this share of its usual pace... */
export const AI_REVERSED_PACE = 0.6;
/** ...and its steering wobbles by up to this much (it is having to think about every turn). */
export const AI_REVERSED_WOBBLE = 0.5;

/**
 * `aiInput` that also follows the race: waits on the grid until GO (so it never jump-starts),
 * fires bump mode at cars right in front of it, arms sparks, reverse and slow charges when a car
 * is closing in from either end, drops oil and sand in front of a car following it and boosts on
 * long straights.
 *
 * With left and right swapped (reverse), the AI knows it and steers the other way, which
 * would make it immune; instead it pays like a careful human: slower and wobbly.
 */
export function aiRaceInput(track: Track, state: GameState, car: CarState, profile: AiProfile): DriverInput {
  if (state.phase === 'countdown') return NO_INPUT;
  const reversed = isReversed(car);
  const drive = aiInput(track, car, reversed ? { ...profile, pace: profile.pace * AI_REVERSED_PACE } : profile);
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
  }
  return { ...drive, useItem };
}
