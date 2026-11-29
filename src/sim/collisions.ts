import { isOnRoad, type Track } from './track';
import { armedCharges, disarm, hitWithCharge, inBumpMode, isTrain, trainHit } from './items';
import type { BumpEvent, CarState, ContactEvent } from './types';

/**
 * Collision shape: each car is two overlapping circles along its length,
 * which approximates the 44 × 25 px sprite well enough for bumping.
 */
export const BODY = {
  radius: 12,
  /** Circle centres at ± this distance along the heading. */
  offset: 10,
};

export const BUMP = {
  /** Bounciness of car-to-car hits (1 = perfectly elastic). */
  restitution: 0.9,
  /** Minimum separation speed after a car-to-car hit, so even soft touches bounce. */
  minBounce: 160,
  /** Bounciness of the kerb walls. */
  wallRestitution: 0.7,
  /** Minimum speed (px/s) a car is bounced away from a kerb it hit, so hits feel like a bump. */
  wallMinBounce: 140,
  /** Impacts slower than this just scrape along the wall (no forced bounce, avoids jitter). */
  wallBumpThreshold: 40,
  /** Fraction of speed along the wall kept: 1 for a glancing scrape, down to this for a square hit. */
  wallFriction: 0.6,
  /** How much an off-centre hit makes a car spin (rad/s per px·px/s). */
  spinFromImpulse: 0.0005,
  /** Cap on spin so hits are fun but not chaotic. */
  maxSpin: 10,
  /** Kerbs twist a car much less than car hits do: a kerb hit is mostly a slowdown. */
  wallSpinScale: 0.25,
  /** Closing speeds (px/s) below this don't make cars skid (gentle touches, pushing). */
  skidMinClosing: 30,
  /** Seconds of skid per px/s of closing speed above skidMinClosing (a 100 px/s rear-end ≈ 0.3 s). */
  skidPerClosing: 0.006,
  /**
   * Skid share for the car that does the hitting with its nose; the car hit in the
   * rear or side gets the full skid.
   */
  hitterSkid: 0.35,
  /**
   * How much weight decides who skids after a hit: each car's skid is scaled by
   * (other car's mass / its own) to this power. 0 = weight doesn't matter.
   */
  massSkidPower: 1,
  /** Longest skid a single hit can cause (s). */
  maxSkid: 1,
  /**
   * Share of its forward speed (along the heading) a car loses in a full-skid hit, less for
   * smaller skids. Crashes should cost time rather than leave the car facing the wrong way.
   */
  crashSpeedLoss: 0.45,
  /**
   * Spin (rad/s) a full skid gives a car, so it visibly fishtails. The car then swings
   * back towards the track direction (`CAR.recover*`), so this sets how far it twists.
   */
  skidSpinKick: 5,
  /**
   * Bump mode (sim/items.ts): a car hit by a car in bump mode skids at least this long,
   * whichever side it was hit on; the car in bump mode doesn't skid at all.
   */
  poweredMinSkid: 0.6,
  /** Spin kick (rad/s, for a full skid) for a car hit by a car in bump mode. */
  poweredSpinKick: 9,
  /** Extra shove (px/s per second of skid) away from a car in bump mode. */
  poweredKnockback: 220,
  /** Hits with a closing speed below this (px/s) are not reported as bump events (pushing, scraping). */
  eventMinStrength: 20,
};

interface Circle {
  x: number;
  y: number;
  /** Offset from the car centre */
  ox: number;
  oy: number;
}

/** The two circles a car body is made of, front and rear. */
export function carCircles(car: CarState): [Circle, Circle] {
  const ox = Math.cos(car.angle) * BODY.offset;
  const oy = Math.sin(car.angle) * BODY.offset;
  return [
    { x: car.x + ox, y: car.y + oy, ox, oy },
    { x: car.x - ox, y: car.y - oy, ox: -ox, oy: -oy },
  ];
}

/** 8 directions around a circle, precomputed for determinism and speed. */
const RING = Array.from({ length: 8 }, (_, i) => ({ x: Math.cos((i * Math.PI) / 4), y: Math.sin((i * Math.PI) / 4) }));

function addSpin(car: CarState, ox: number, oy: number, dvx: number, dvy: number, scale = 1): void {
  // Torque-ish: cross product of contact offset and velocity change
  const spin = car.spin + (ox * dvy - oy * dvx) * BUMP.spinFromImpulse * scale;
  car.spin = Math.max(-BUMP.maxSpin, Math.min(spin, BUMP.maxSpin));
}

/** Keep a car on the road: the outer edge of the kerb acts as a wall. */
export function collideWithWalls(track: Track, car: CarState, bumps?: BumpEvent[]): void {
  for (const c of carCircles(car)) {
    let nx = 0;
    let ny = 0;
    // Push out in small steps until the whole circle is back on the road
    for (let iter = 0; iter < 16; iter++) {
      let sx = 0;
      let sy = 0;
      let hits = 0;
      for (const d of RING) {
        if (!isOnRoad(track, c.x + d.x * BODY.radius, c.y + d.y * BODY.radius)) {
          sx += d.x;
          sy += d.y;
          hits++;
        }
      }
      if (hits === 0) break;
      let len = Math.hypot(sx, sy);
      if (len < 1e-6) {
        // Off-road on opposite sides (should not happen on a wide road): head for the centerline
        const p = track.centerline.project(c.x, c.y);
        sx = c.x - p.x;
        sy = c.y - p.y;
        len = Math.hypot(sx, sy) || 1;
      }
      // Normal points from the wall towards the road
      const px = -sx / len;
      const py = -sy / len;
      car.x += px * 2;
      car.y += py * 2;
      c.x += px * 2;
      c.y += py * 2;
      nx = px;
      ny = py;
    }
    if (nx === 0 && ny === 0) continue;

    // Bounce: reflect the velocity component going into the wall
    const vn = car.vx * nx + car.vy * ny;
    if (vn < 0) {
      const tx = -ny;
      const ty = nx;
      const speed = Math.hypot(car.vx, car.vy);
      // How square the hit is: 0 = glancing, 1 = head-on. Square hits lose more speed.
      const squareness = speed > 0 ? -vn / speed : 0;
      const keep = 1 - (1 - BUMP.wallFriction) * squareness;
      const vt = (car.vx * tx + car.vy * ty) * keep;
      const bounce = -vn * BUMP.wallRestitution;
      const newVn = -vn > BUMP.wallBumpThreshold ? Math.max(bounce, BUMP.wallMinBounce) : bounce;
      const vx = vt * tx + newVn * nx;
      const vy = vt * ty + newVn * ny;
      addSpin(car, c.ox, c.oy, vx - car.vx, vy - car.vy, BUMP.wallSpinScale);
      if (-vn >= BUMP.eventMinStrength) {
        bumps?.push({
          kind: 'wall', x: c.x - nx * BODY.radius, y: c.y - ny * BODY.radius, nx, ny, strength: -vn, cars: [car.id], powered: false, train: false,
        });
      }
      car.vx = vx;
      car.vy = vy;
    }
  }
}

/** Bump every pair of overlapping cars apart; a heavier car (`CarSpec.mass`) gives way less. */
export function collideCars(cars: readonly CarState[], bumps?: BumpEvent[], contacts?: ContactEvent[]): void {
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      collidePair(cars[i]!, cars[j]!, bumps, contacts);
    }
  }
}

function collidePair(a: CarState, b: CarState, bumps?: BumpEvent[], contacts?: ContactEvent[]): void {
  // Quick reject: too far apart for any circles to touch
  const reach = 2 * (BODY.radius + BODY.offset);
  if (Math.abs(a.x - b.x) > reach || Math.abs(a.y - b.y) > reach) return;

  // Find the deepest overlapping circle pair
  let best: { nx: number; ny: number; depth: number; ca: Circle; cb: Circle } | null = null;
  for (const ca of carCircles(a)) {
    for (const cb of carCircles(b)) {
      const dx = cb.x - ca.x;
      const dy = cb.y - ca.y;
      const dist = Math.hypot(dx, dy);
      const depth = 2 * BODY.radius - dist;
      if (depth > 0 && (!best || depth > best.depth)) {
        // Exactly on top of each other: push apart sideways relative to a
        const nx = dist > 1e-6 ? dx / dist : -Math.sin(a.angle);
        const ny = dist > 1e-6 ? dy / dist : Math.cos(a.angle);
        best = { nx, ny, depth, ca, cb };
      }
    }
  }
  if (!best) return;
  const { nx, ny, depth, ca, cb } = best;

  // An armed contact charge goes off at any touch, however soft, and is used up. Two armed
  // cars both get the other's effect. (Collect first, so a's charge can't land before b's is read.)
  // A car that has finished is only an obstacle: a charge stays armed for a car still racing.
  const fromA = b.finishTick === null ? armedCharges(a) : [];
  const fromB = a.finishTick === null ? armedCharges(b) : [];
  if (fromA.length > 0 || fromB.length > 0) {
    const x = (ca.x + cb.x) / 2;
    const y = (ca.y + cb.y) / 2;
    for (const [from, to, kinds] of [[a, b, fromA], [b, a, fromB]] as const) {
      for (const kind of kinds) {
        disarm(from, kind);
        hitWithCharge(to, kind);
        contacts?.push({ kind, from: from.id, to: to.id, x, y });
      }
    }
  }

  // An express train doesn't give way: it ploughs the other car aside (two trains bump as equals)
  if (isTrain(a) !== isTrain(b)) {
    const [train, car, cc, sign] = isTrain(a) ? [a, b, cb, 1] : [b, a, ca, -1];
    const strength = -((car.vx - train.vx) * nx + (car.vy - train.vy) * ny) * sign;
    const torque = cc.ox * ny * sign - cc.oy * nx * sign;
    if (trainHit(train, car, nx * sign, ny * sign, depth, torque)) {
      bumps?.push({
        kind: 'car', x: (ca.x + cb.x) / 2, y: (ca.y + cb.y) / 2, nx, ny, strength: Math.max(strength, 0), cars: [a.id, b.id], powered: true, train: true,
      });
    }
    return;
  }

  // Separate, the lighter car moving further
  const ia = 1 / a.spec.mass;
  const ib = 1 / b.spec.mass;
  const shareA = ia / (ia + ib);
  a.x -= nx * depth * shareA;
  a.y -= ny * depth * shareA;
  b.x += nx * depth * (1 - shareA);
  b.y += ny * depth * (1 - shareA);

  // Impulse j along the normal: each car's speed changes by j / its mass
  const closing = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (closing >= 0) return; // already moving apart
  // Separation speed afterwards is closing + j (ia + ib); make it at least minBounce
  const j = Math.max(-(1 + BUMP.restitution) * closing, BUMP.minBounce - closing) / (ia + ib);
  a.vx -= j * ia * nx;
  a.vy -= j * ia * ny;
  b.vx += j * ib * nx;
  b.vy += j * ib * ny;
  addSpin(a, ca.ox, ca.oy, -j * ia * nx, -j * ia * ny);
  addSpin(b, cb.ox, cb.oy, j * ib * nx, j * ib * ny);
  const powerA = inBumpMode(a);
  const powerB = inBumpMode(b);
  if (-closing >= BUMP.eventMinStrength) {
    // Contact point: halfway between the touching circles (separation moved both equally)
    bumps?.push({
      kind: 'car', x: (ca.x + cb.x) / 2, y: (ca.y + cb.y) / 2, nx, ny, strength: -closing, cars: [a.id, b.id], powered: powerA || powerB, train: false,
    });
  }

  // Hits knock the tyres loose for a moment. Mostly for the car that is hit: being
  // rear-ended or side-swiped makes you fishtail, ramming with your nose much less.
  // A car in bump mode doesn't skid itself, and knocks the other car about far harder.
  // That uses up its charge: bump mode lasts until its first real hit (not a nudge).
  // Weight counts too: a heavy car shrugs off a hit from a light one and knocks it about more.
  const skid = (-closing - BUMP.skidMinClosing) * BUMP.skidPerClosing;
  if (skid > 0) {
    // Push on a is -n, on b is +n; it's a nose hit when the push opposes the heading
    const torqueA = ca.ox * -ny + ca.oy * nx;
    const torqueB = cb.ox * ny - cb.oy * nx;
    const skidA = Math.min(skid * massSkid(a, b), BUMP.maxSkid);
    const skidB = Math.min(skid * massSkid(b, a), BUMP.maxSkid);
    if (powerB) knockAbout(a, skidA, torqueA, -nx, -ny);
    else if (!powerA) applySkid(a, skidA * victimShare(a, -nx, -ny), torqueA, BUMP.skidSpinKick);
    if (powerA) knockAbout(b, skidB, torqueB, nx, ny);
    else if (!powerB) applySkid(b, skidB * victimShare(b, nx, ny), torqueB, BUMP.skidSpinKick);
    if (powerA) a.bumpTime = 0;
    if (powerB) b.bumpTime = 0;
  }
}

/**
 * Multiplier on the skid a hit gives `car` from hitting `other`: 1 for equal weights, more for
 * the lighter car, less for the heavier one.
 */
export function massSkid(car: CarState, other: CarState): number {
  return (other.spec.mass / car.spec.mass) ** BUMP.massSkidPower;
}

/** A car hit by a car in bump mode: a long skid, a hard spin and a shove along (px, py), less for a heavy car. */
function knockAbout(car: CarState, skid: number, torque: number, px: number, py: number): void {
  const s = Math.min(Math.max(skid, BUMP.poweredMinSkid), BUMP.maxSkid);
  applySkid(car, s, torque, BUMP.poweredSpinKick);
  car.vx += (px * BUMP.poweredKnockback * s) / car.spec.mass;
  car.vy += (py * BUMP.poweredKnockback * s) / car.spec.mass;
}

/** 1 when pushed from behind or the side, down to hitterSkid when pushed back onto the nose. */
function victimShare(car: CarState, px: number, py: number): number {
  const along = px * Math.cos(car.angle) + py * Math.sin(car.angle); // -1 = pushed backwards
  return along >= 0 ? 1 : 1 - (1 - BUMP.hitterSkid) * -along;
}

/**
 * Loosen a car's tyres, slow it down and make it fishtail. `torque` is the cross product of contact
 * offset and push; its sign picks the way to spin (a dead-centre hit keeps the car's
 * current spin direction, or turns clockwise).
 */
function applySkid(car: CarState, skid: number, torque: number, spinKick: number): void {
  car.skid = Math.max(car.skid, skid);
  // Lose forward speed, keep the sideways shove
  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  const forward = car.vx * fx + car.vy * fy;
  if (forward > 0) {
    const lost = forward * BUMP.crashSpeedLoss * Math.min(skid / BUMP.maxSkid, 1);
    car.vx -= fx * lost;
    car.vy -= fy * lost;
  }
  const dir = Math.abs(torque) > 1e-6 ? Math.sign(torque) : car.spin < 0 ? -1 : 1;
  const kick = dir * spinKick * Math.min(skid / BUMP.maxSkid, 1);
  if (Math.abs(car.spin) < Math.abs(kick) || Math.sign(car.spin) !== dir) car.spin = kick;
}
