import { describe, expect, it } from 'vitest';
import { CELL_SIZE, ROAD_WIDTH, TILE_SIZE, isOnRoad, parseTrack, startGrid, tileAt } from '../src/sim/track';
import { TRACKS } from '../src/tracks/tracks';
import { SMALL_LOOP, realSurfaceMasks, track1 } from './helpers';

const masks = realSurfaceMasks();

describe('parseTrack', () => {
  it('expands each ASCII cell into ROAD_WIDTH × ROAD_WIDTH tiles', () => {
    const track = parseTrack(SMALL_LOOP, masks);
    expect(track.cols).toBe(6 * ROAD_WIDTH);
    expect(track.rows).toBe(5 * ROAD_WIDTH);
    expect(tileAt(track, 0, 0)).toBeNull();
    expect(tileAt(track, ROAD_WIDTH, ROAD_WIDTH)).not.toBeNull();
  });

  it('puts kerbs on the outside and plain asphalt or inner kerbs inside', () => {
    const track = parseTrack(SMALL_LOOP, masks);
    const shape = (c: number, r: number): string | undefined => tileAt(track, c, r)?.shape;
    const W = ROAD_WIDTH;
    // Top-left cell (1,1) is a bend: large rounded outer corner top-left, inner kerb bottom-right
    expect(shape(W, W)).toBe('arcNW');
    expect(shape(2 * W - 1, 2 * W - 1)).toBe('innerSE');
    // Top straight (2,1): kerb on top, kerb on the bottom (grass block below)
    expect(shape(2 * W, W)).toBe('kerbN');
    expect(shape(2 * W, 2 * W - 1)).toBe('kerbS');
  });

  it('rounds the outside of every bend with a 2 × 2 arc piece', () => {
    const track = parseTrack(SMALL_LOOP, masks);
    const shape = (c: number, r: number): string | undefined => tileAt(track, c, r)?.shape;
    const W = ROAD_WIDTH;
    // Bends of SMALL_LOOP: cells (1,1) NW, (4,1) NE, (4,3) SE, (1,3) SW
    expect([shape(W, W), shape(W + 1, W), shape(W, W + 1)]).toEqual(['arcNW', 'arcNWN', 'arcNWW']);
    const ne = { c: 5 * W - 1, r: W };
    expect([shape(ne.c, ne.r), shape(ne.c - 1, ne.r), shape(ne.c, ne.r + 1)]).toEqual(['arcNE', 'arcNEN', 'arcNEE']);
    const se = { c: 5 * W - 1, r: 4 * W - 1 };
    expect([shape(se.c, se.r), shape(se.c - 1, se.r), shape(se.c, se.r - 1)]).toEqual(['arcSE', 'arcSES', 'arcSEE']);
    const sw = { c: W, r: 4 * W - 1 };
    expect([shape(sw.c, sw.r), shape(sw.c + 1, sw.r), shape(sw.c, sw.r - 1)]).toEqual(['arcSW', 'arcSWS', 'arcSWW']);
    // Straights keep their plain kerbs
    expect(shape(2 * W, W)).toBe('kerbN');
  });

  it('draws the finish line as a single line of tiles across the road', () => {
    const track = parseTrack(SMALL_LOOP, masks);
    const finish = track.tiles.flatMap((t, i) => (t?.finish ? [i % track.cols] : []));
    expect(finish).toHaveLength(ROAD_WIDTH); // one tile per lane across the road
    expect(new Set(finish).size).toBe(1); // all in the same column
  });

  it('starts the centerline on the finish line, facing the arrow', () => {
    const track = parseTrack(SMALL_LOOP, masks);
    const p = track.centerline.pointAt(0);
    expect(p.x).toBeCloseTo(track.start.x);
    expect(p.y).toBeCloseTo(track.start.y);
    expect(track.start.angle).toBeCloseTo(0); // '>' = east
  });

  it('builds a closed centerline for the real track', () => {
    const track = track1();
    const pts = track.centerline.points;
    const first = pts[0]!;
    const last = pts[pts.length - 1]!;
    // Last point is the start cell's entry edge, half a tile before the finish line
    expect(Math.hypot(first.x - last.x, first.y - last.y)).toBeLessThanOrEqual(CELL_SIZE);
    expect(track.centerline.length).toBeGreaterThan(10_000);
  });

  it.each(TRACKS.map((t) => [t.name, t] as const))('parses the %s track with room for a full grid', (_name, def) => {
    const track = parseTrack(def.map, masks);
    expect(track.centerline.length).toBeGreaterThan(5 * CELL_SIZE);
    for (const p of startGrid(track, 8)) expect(isOnRoad(track, p.x, p.y)).toBe(true);
  });

  it('has a unique name for every track', () => {
    expect(new Set(TRACKS.map((t) => t.name)).size).toBe(TRACKS.length);
  });

  it.each([
    ['road touching 3 others', ['.....', '.###.', '.##..', '.#>#.', '.....'], /needs exactly 2/],
    ['no start', ['....', '.##.', '.##.', '....'], /no start/],
    ['two starts', ['......', '.#>##.', '.#..#.', '.#>##.', '......'], /more than one start/],
    ['start on a bend', ['....', '.>#.', '.##.', '....'], /straight/],
    ['a separate second loop', ['.........', '.###.##..', '.#.#.##..', '.#>#.....', '.........'], /needs exactly 2|not part of the loop/],
  ])('rejects %s', (_name, rows, message) => {
    expect(() => parseTrack(rows, masks)).toThrow(message);
  });
});

describe('isOnRoad', () => {
  const track = parseTrack(SMALL_LOOP, masks);

  it('is false on grass and true in the middle of the road', () => {
    expect(isOnRoad(track, 5, 5)).toBe(false);
    expect(isOnRoad(track, track.start.x, track.start.y)).toBe(true);
  });

  it('follows the large rounded outer corner of a bend', () => {
    // Top-left bend cell (1,1): the arc curves around the cell's inner (bottom-right) corner
    const pivot = 2 * CELL_SIZE;
    const at = (dist: number, deg: number): boolean => {
      const a = (deg * Math.PI) / 180;
      return isOnRoad(track, pivot - Math.cos(a) * dist, pivot - Math.sin(a) * dist);
    };
    for (const deg of [0, 30, 45, 60, 90]) {
      expect(at(CELL_SIZE * 0.85, deg), `${deg}° inside`).toBe(true);
      expect(at(CELL_SIZE * 1.1, deg), `${deg}° outside`).toBe(false);
    }
    // The square corner itself is grass now
    expect(isOnRoad(track, CELL_SIZE + TILE_SIZE / 2, CELL_SIZE + TILE_SIZE / 2)).toBe(false);
  });

  it('places every grid slot on the road', () => {
    for (const p of startGrid(track1(), 6)) {
      expect(isOnRoad(track1(), p.x, p.y)).toBe(true);
    }
  });
});
