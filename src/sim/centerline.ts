export interface Point {
  x: number;
  y: number;
}

export interface CenterlinePoint extends Point {
  /** Direction of travel along the line, radians. */
  angle: number;
}

export interface Projection extends CenterlinePoint {
  /** Distance along the line from its start, in [0, length). */
  s: number;
  /** Signed sideways distance from the line: positive = right of travel direction. */
  offset: number;
}

/**
 * A closed polyline in race direction. Distance along it (`s`) is the basis for
 * progress, lap counting, wrong-way detection and AI steering.
 */
export class Centerline {
  readonly points: readonly Point[];
  /** cumulative[i] = distance from points[0] to points[i] */
  private readonly cumulative: number[];
  readonly length: number;

  constructor(points: readonly Point[]) {
    if (points.length < 3) throw new Error('Centerline needs at least 3 points');
    this.points = points;
    this.cumulative = [];
    let total = 0;
    for (let i = 0; i < points.length; i++) {
      this.cumulative.push(total);
      total += segmentLength(this.at(i), this.at(i + 1));
    }
    this.length = total;
  }

  private at(i: number): Point {
    return this.points[((i % this.points.length) + this.points.length) % this.points.length]!;
  }

  /** Wrap any distance into [0, length). */
  wrap(s: number): number {
    return ((s % this.length) + this.length) % this.length;
  }

  /** Shortest signed distance from s1 to s2 along the loop, in [-length/2, length/2). */
  delta(s1: number, s2: number): number {
    return this.wrap(s2 - s1 + this.length / 2) - this.length / 2;
  }

  pointAt(s: number): CenterlinePoint {
    s = this.wrap(s);
    // Binary search for the segment containing s
    let lo = 0;
    let hi = this.points.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.cumulative[mid]! <= s) lo = mid;
      else hi = mid - 1;
    }
    const a = this.at(lo);
    const b = this.at(lo + 1);
    const len = segmentLength(a, b);
    const t = len > 0 ? (s - this.cumulative[lo]!) / len : 0;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, angle: Math.atan2(b.y - a.y, b.x - a.x) };
  }

  /**
   * Nearest point on the line. Pass `nearS` and `window` to only consider the part of the
   * line within `window` of `nearS`; this stops a car that cuts across the grass from
   * snapping to a completely different part of the track.
   */
  project(x: number, y: number, nearS?: number, window?: number): Projection {
    let best: Projection | null = null;
    let bestDist = Infinity;
    for (let i = 0; i < this.points.length; i++) {
      const a = this.at(i);
      const b = this.at(i + 1);
      const len = segmentLength(a, b);
      if (nearS !== undefined && window !== undefined) {
        const mid = this.cumulative[i]! + len / 2;
        if (Math.abs(this.delta(nearS, mid)) > window + len / 2) continue;
      }
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const t = len > 0 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (len * len))) : 0;
      const px = a.x + dx * t;
      const py = a.y + dy * t;
      const dist = (x - px) ** 2 + (y - py) ** 2;
      if (dist < bestDist) {
        bestDist = dist;
        // Cross product sign: canvas y points down, so positive = right of travel direction
        const side = Math.sign(dx * (y - a.y) - dy * (x - a.x)) || 1;
        best = {
          x: px,
          y: py,
          angle: Math.atan2(dy, dx),
          s: this.wrap(this.cumulative[i]! + len * t),
          offset: side * Math.sqrt(dist),
        };
      }
    }
    // Nothing inside the window (should not happen with a sensible window): fall back to global search
    return best ?? this.project(x, y);
  }
}

function segmentLength(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}
