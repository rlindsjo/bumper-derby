/** See src/sim/track.ts for the format. One character = one tile. */
export const TRACK_1: readonly string[] = [
  '........................',
  '.#########......######..',
  '.#.......#......#....#..',
  '.#.......#......#....#..',
  '.#.......####...#....#..',
  '.#..........#...###..#..',
  '.#..........#.....#..#..',
  '.#..........#######..#..',
  '.#...................#..',
  '.#...................#..',
  '.###########>#########..',
  '........................',
];

/** Two hairpin bends up from the back straight. */
export const TRACK_ZIGZAG: readonly string[] = [
  '...................',
  '.########>########.',
  '.#...............#.',
  '.#..###...###....#.',
  '.#..#.#...#.#....#.',
  '.####.#####.######.',
  '...................',
];

/** Short and tight, so the pack stays together and bumps a lot. */
export const TRACK_BOWL: readonly string[] = [
  '............',
  '.####>#####.',
  '.#........#.',
  '.#..####..#.',
  '.#..#..#..#.',
  '.####..####.',
  '............',
];

/** Twisty, with a chicane and a long sweeper. */
export const TRACK_SNAKE: readonly string[] = [
  '.................',
  '.###<###.........',
  '.#.....#..######.',
  '.#.....####....#.',
  '.#.............#.',
  '.###...#####...#.',
  '...#...#...#...#.',
  '...#####...#####.',
  '.................',
];

/** Road look; physics are the same on every surface. */
export type Surface = 'asphalt' | 'dirt' | 'sand';

export interface TrackDef {
  name: string;
  map: readonly string[];
  surface: Surface;
}

/** Tracks offered on the start menu, in menu order. */
export const TRACKS: readonly TrackDef[] = [
  { name: 'Classic', map: TRACK_1, surface: 'asphalt' },
  { name: 'Bowl', map: TRACK_BOWL, surface: 'asphalt' },
  { name: 'Zigzag', map: TRACK_ZIGZAG, surface: 'dirt' },
  { name: 'Snake', map: TRACK_SNAKE, surface: 'sand' },
];
