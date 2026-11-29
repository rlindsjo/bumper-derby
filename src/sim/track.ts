import { Centerline, type Point } from './centerline';

/**
 * Track built from ASCII art. Each character is a square of ROAD_WIDTH × ROAD_WIDTH tiles:
 *
 *   # = road           > < ^ v = road with the start/finish line, arrow = race direction
 *   anything else = grass (use '.' or space)
 *
 * The road must be one closed loop where every road cell touches exactly two other road
 * cells (up/down/left/right). Tile shapes (kerbs, corners, plain asphalt) are picked
 * automatically. Keep at least one grass cell between parallel road sections.
 */

/** Size of one tile in world px (= the Kenney art size, drawn 1:1). */
export const TILE_SIZE = 128;
/** Road width in tiles; one ASCII character covers ROAD_WIDTH × ROAD_WIDTH tiles. */
export const ROAD_WIDTH = 2;
/** Size of one ASCII cell in world px. */
export const CELL_SIZE = TILE_SIZE * ROAD_WIDTH;
/** Surface mask resolution: cells per tile side (128 / 32 = 4 px per cell). */
export const MASK_RES = 32;

type Dir = 'N' | 'E' | 'S' | 'W';
type Corner = 'NW' | 'NE' | 'SE' | 'SW';

/**
 * Tile shape, named after where its kerbs are (i.e. which sides face grass):
 * - plain: asphalt only
 * - kerbX: kerb along side X
 * - innerX: small rounded kerb in corner X (inside of a bend)
 * - outerX: kerbs along both sides of corner X, rounded (outside of a bend)
 * - narrowNS / narrowWE: kerbs on two opposite sides (1-tile wide road)
 * - tightX: outerX plus inner kerb in the opposite corner (1-tile wide bend)
 * - arcX, arcXY: the large rounded outside of a bend (ROAD_WIDTH >= 2), a 2 × 2 tile piece
 *   in corner X of the cell: arcX is the corner tile, arcXY the tile next to it along side Y
 */
export type TileShape =
  | 'plain'
  | `kerb${Dir}`
  | `inner${Corner}`
  | `outer${Corner}`
  | 'narrowNS'
  | 'narrowWE'
  | `tight${Corner}`
  | `arc${Corner}`
  | `arc${ArcSide}`;

/** The two tiles next to an arc's corner tile, named after corner + the side they lie along. */
type ArcSide = 'NWN' | 'NWW' | 'NEN' | 'NEE' | 'SES' | 'SEE' | 'SWS' | 'SWW';

export const TILE_SHAPES: readonly TileShape[] = [
  'plain',
  'kerbN', 'kerbE', 'kerbS', 'kerbW',
  'innerNW', 'innerNE', 'innerSE', 'innerSW',
  'outerNW', 'outerNE', 'outerSE', 'outerSW',
  'narrowNS', 'narrowWE',
  'tightNW', 'tightNE', 'tightSE', 'tightSW',
  'arcNW', 'arcNE', 'arcSE', 'arcSW',
  'arcNWN', 'arcNWW', 'arcNEN', 'arcNEE', 'arcSES', 'arcSEE', 'arcSWS', 'arcSWW',
];

/** Per tile shape, MASK_RES × MASK_RES cells, 1 = drivable road. Built from the tile art. */
export type SurfaceMasks = Readonly<Record<TileShape, Uint8Array>>;

export interface RoadTile {
  shape: TileShape;
  /** Part of the start/finish line; `finishAxis` is the race direction axis there. */
  finish: boolean;
  finishAxis: 'NS' | 'EW';
}

export interface Pose {
  x: number;
  y: number;
  angle: number;
}

export interface Track {
  /** Size in tiles */
  cols: number;
  rows: number;
  /** Row-major, null = grass */
  tiles: readonly (RoadTile | null)[];
  /** Middle of the road in race direction; s = 0 is on the start/finish line. */
  centerline: Centerline;
  /** On the start/finish line, facing race direction. */
  start: Pose;
  surface: SurfaceMasks;
}

const STEP: Record<Dir, { dx: number; dy: number }> = {
  N: { dx: 0, dy: -1 },
  E: { dx: 1, dy: 0 },
  S: { dx: 0, dy: 1 },
  W: { dx: -1, dy: 0 },
};
const OPPOSITE: Record<Dir, Dir> = { N: 'S', E: 'W', S: 'N', W: 'E' };
const OPPOSITE_CORNER: Record<Corner, Corner> = { NW: 'SE', NE: 'SW', SE: 'NW', SW: 'NE' };
const ARROWS: Record<string, Dir> = { '^': 'N', '>': 'E', v: 'S', '<': 'W' };
/** Arc tiles beside the corner tile: along its N/S side (horizontal neighbour) and E/W side (vertical). */
const ARC_SIDES: Record<Corner, { alongNS: TileShape; alongEW: TileShape }> = {
  NW: { alongNS: 'arcNWN', alongEW: 'arcNWW' },
  NE: { alongNS: 'arcNEN', alongEW: 'arcNEE' },
  SE: { alongNS: 'arcSES', alongEW: 'arcSEE' },
  SW: { alongNS: 'arcSWS', alongEW: 'arcSWW' },
};
const DIRS: readonly Dir[] = ['N', 'E', 'S', 'W'];
const CORNERS: readonly Corner[] = ['NW', 'NE', 'SE', 'SW'];

export function tileAt(track: Track, col: number, row: number): RoadTile | null {
  if (col < 0 || row < 0 || col >= track.cols || row >= track.rows) return null;
  return track.tiles[row * track.cols + col] ?? null;
}

export function isOnRoad(track: Track, x: number, y: number): boolean {
  const col = Math.floor(x / TILE_SIZE);
  const row = Math.floor(y / TILE_SIZE);
  const tile = tileAt(track, col, row);
  if (!tile) return false;
  const cell = TILE_SIZE / MASK_RES;
  const mx = Math.floor((x - col * TILE_SIZE) / cell);
  const my = Math.floor((y - row * TILE_SIZE) / cell);
  return track.surface[tile.shape][my * MASK_RES + mx] === 1;
}

export function parseTrack(source: readonly string[], surface: SurfaceMasks): Track {
  const cellRows = source.length;
  const cellCols = Math.max(...source.map((line) => line.length));
  const char = (c: number, r: number): string => source[r]?.[c] ?? '.';
  const isRoad = (c: number, r: number): boolean => char(c, r) === '#' || char(c, r) in ARROWS;
  const where = (c: number, r: number): string => `track row ${r + 1}, column ${c + 1}`;

  // 1. Check the layout and find which neighbours each road cell connects to
  const connections = new Map<number, Dir[]>();
  let start: { c: number; r: number; dir: Dir } | null = null;
  for (let r = 0; r < cellRows; r++) {
    for (let c = 0; c < cellCols; c++) {
      if (!isRoad(c, r)) continue;
      const conns = DIRS.filter((d) => isRoad(c + STEP[d].dx, r + STEP[d].dy));
      if (conns.length !== 2) {
        throw new Error(
          `${where(c, r)}: road touches ${conns.length} other road cells (${conns.join(', ') || 'none'}), ` +
            'needs exactly 2. Keep a grass gap between parallel roads.',
        );
      }
      const arrow = ARROWS[char(c, r)];
      if (arrow) {
        if (start) throw new Error(`${where(c, r)}: more than one start arrow`);
        if (!conns.includes(arrow) || !conns.includes(OPPOSITE[arrow])) {
          throw new Error(`${where(c, r)}: start must be on a straight in the arrow's direction`);
        }
        start = { c, r, dir: arrow };
      }
      connections.set(r * cellCols + c, conns);
    }
  }
  if (!start) throw new Error('Track has no start (use one of > < ^ v on the road)');

  // 2. Expand cells to tiles and pick each tile's shape from its grass neighbours
  const cols = cellCols * ROAD_WIDTH;
  const rows = cellRows * ROAD_WIDTH;
  const road = (tc: number, tr: number): boolean => isRoad(Math.floor(tc / ROAD_WIDTH), Math.floor(tr / ROAD_WIDTH));
  const finishAxis = start.dir === 'N' || start.dir === 'S' ? 'NS' : 'EW';

  // The finish line is one row of tiles across the road: the one just past the start cell's centre
  const startCentre = { x: (start.c + 0.5) * CELL_SIZE, y: (start.r + 0.5) * CELL_SIZE };
  const finishTile = {
    c: Math.floor((startCentre.x + STEP[start.dir].dx) / TILE_SIZE),
    r: Math.floor((startCentre.y + STEP[start.dir].dy) / TILE_SIZE),
  };
  const finishPoint: Point =
    finishAxis === 'EW'
      ? { x: (finishTile.c + 0.5) * TILE_SIZE, y: startCentre.y }
      : { x: startCentre.x, y: (finishTile.r + 0.5) * TILE_SIZE };

  const tiles: (RoadTile | null)[] = [];
  for (let tr = 0; tr < rows; tr++) {
    for (let tc = 0; tc < cols; tc++) {
      if (!road(tc, tr)) {
        tiles.push(null);
        continue;
      }
      const inStartCell = Math.floor(tc / ROAD_WIDTH) === start.c && Math.floor(tr / ROAD_WIDTH) === start.r;
      const onLine = finishAxis === 'EW' ? tc === finishTile.c : tr === finishTile.r;
      tiles.push({ shape: tileShape(tc, tr), finish: inStartCell && onLine, finishAxis });
    }
  }

  function tileShape(tc: number, tr: number): TileShape {
    return arcShape(tc, tr) ?? edgeShape(tc, tr);
  }

  /** Part of the large rounded outside of a bend, which needs a road at least 2 tiles wide. */
  function arcShape(tc: number, tr: number): TileShape | null {
    if (ROAD_WIDTH < 2) return null;
    const [c, r] = [Math.floor(tc / ROAD_WIDTH), Math.floor(tr / ROAD_WIDTH)];
    const grassSides = DIRS.filter((d) => !isRoad(c + STEP[d].dx, r + STEP[d].dy)).join('');
    const corner = ({ NE: 'NE', ES: 'SE', SW: 'SW', NW: 'NW' } as const)[grassSides as 'NE' | 'ES' | 'SW' | 'NW'];
    if (!corner) return null; // not a bend
    const [v, h] = [corner[0], corner[1]];
    // Corner tile of the cell, and the step from it into the cell
    const cc = c * ROAD_WIDTH + (h === 'W' ? 0 : ROAD_WIDTH - 1);
    const cr = r * ROAD_WIDTH + (v === 'N' ? 0 : ROAD_WIDTH - 1);
    const ix = h === 'W' ? 1 : -1;
    const iy = v === 'N' ? 1 : -1;
    if (tc === cc && tr === cr) return `arc${corner}`;
    if (tc === cc + ix && tr === cr) return ARC_SIDES[corner].alongNS;
    if (tc === cc && tr === cr + iy) return ARC_SIDES[corner].alongEW;
    return null;
  }

  /** Shape from the grass around the tile: kerbs, small corners, plain asphalt. */
  function edgeShape(tc: number, tr: number): TileShape {
    const grass = (d: Dir): boolean => !road(tc + STEP[d].dx, tr + STEP[d].dy);
    const sides = DIRS.filter(grass);
    // A corner only matters if both sides next to it are road
    const corners = CORNERS.filter((k) => {
      const [v, h] = [k[0] as Dir, k[1] as Dir];
      return !grass(v) && !grass(h) && !road(tc + STEP[h].dx, tr + STEP[v].dy);
    });
    const key = sides.join('');
    if (key === '') return corners[0] ? `inner${corners[0]}` : 'plain';
    if (key === 'NS') return 'narrowNS';
    if (key === 'EW') return 'narrowWE';
    if (sides.length === 1) return `kerb${sides[0]!}`;
    // Two adjacent grass sides: N+E, E+S, S+W or N+W
    const corner = ({ NE: 'NE', ES: 'SE', SW: 'SW', NW: 'NW' } as const)[key as 'NE' | 'ES' | 'SW' | 'NW'];
    if (!corner) throw new Error(`Unexpected road shape at tile ${tc},${tr} (grass on ${key})`);
    return corners.includes(OPPOSITE_CORNER[corner]) ? `tight${corner}` : `outer${corner}`;
  }

  // 3. Follow the loop from the start in race direction, building the centerline
  const half = CELL_SIZE / 2;
  const centre = (c: number, r: number): Point => ({ x: c * CELL_SIZE + half, y: r * CELL_SIZE + half });
  const edgeMid = (c: number, r: number, d: Dir): Point => {
    const m = centre(c, r);
    return { x: m.x + STEP[d].dx * half, y: m.y + STEP[d].dy * half };
  };

  const points: Point[] = [finishPoint]; // s = 0 on the start/finish line
  let { c, r } = start;
  let travel: Dir = start.dir;
  let visited = 0;
  do {
    visited++;
    const entry = OPPOSITE[travel];
    const exit = connections.get(r * cellCols + c)!.find((d) => d !== entry)!;
    if (visited > 1) points.push(...cellPath(c, r, entry, exit));
    travel = exit;
    c += STEP[exit].dx;
    r += STEP[exit].dy;
  } while (c !== start.c || r !== start.r);
  points.push(edgeMid(start.c, start.r, OPPOSITE[start.dir]));

  if (visited !== connections.size) {
    throw new Error(`Track has ${connections.size - visited} road cells that are not part of the loop through the start`);
  }

  return {
    cols,
    rows,
    tiles,
    centerline: new Centerline(points),
    start: { ...finishPoint, angle: Math.atan2(STEP[start.dir].dy, STEP[start.dir].dx) },
    surface,
  };

  /** Centerline points through one cell, from the entry edge (inclusive) to the exit edge (exclusive). */
  function cellPath(c: number, r: number, entry: Dir, exit: Dir): Point[] {
    const from = edgeMid(c, r, entry);
    if (exit === OPPOSITE[entry]) return [from];
    // Bend: quarter circle around the cell corner shared by the entry and exit sides
    const m = centre(c, r);
    const pivot = {
      x: m.x + (STEP[entry].dx + STEP[exit].dx) * half,
      y: m.y + (STEP[entry].dy + STEP[exit].dy) * half,
    };
    const to = edgeMid(c, r, exit);
    const a0 = Math.atan2(from.y - pivot.y, from.x - pivot.x);
    const a1 = Math.atan2(to.y - pivot.y, to.x - pivot.x);
    let sweep = a1 - a0;
    if (sweep > Math.PI) sweep -= 2 * Math.PI;
    if (sweep < -Math.PI) sweep += 2 * Math.PI;
    const steps = 8;
    const out: Point[] = [];
    for (let i = 0; i < steps; i++) {
      const a = a0 + (sweep * i) / steps;
      out.push({ x: pivot.x + Math.cos(a) * half, y: pivot.y + Math.sin(a) * half });
    }
    return out;
  }
}

/** Grid positions behind the start line, two abreast and staggered. */
export function startGrid(track: Track, count: number): Pose[] {
  const { x, y, angle } = track.start;
  const fx = Math.cos(angle);
  const fy = Math.sin(angle);
  const poses: Pose[] = [];
  for (let i = 0; i < count; i++) {
    const back = 60 + i * 45;
    const side = (i % 2 === 0 ? -1 : 1) * CELL_SIZE * 0.17; // positive = right of travel direction
    poses.push({ x: x - fx * back - fy * side, y: y - fy * back + fx * side, angle });
  }
  return poses;
}
