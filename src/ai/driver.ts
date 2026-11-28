import { CAR } from '../sim/car';
import type { Track } from '../sim/track';
import { forwardSpeed, type CarState, type DriverInput } from '../sim/types';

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
  const target = CAR.maxSpeed * profile.pace * (1 - 0.45 * Math.min(bend / (Math.PI / 2), 1));

  return {
    throttle: speed < target,
    brake: speed > target + 80,
    steer: Math.max(-1, Math.min(diff * 2.5, 1)),
  };
}
