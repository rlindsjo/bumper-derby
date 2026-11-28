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

/** Tracks offered on the start menu, in menu order. */
export const TRACKS: readonly { name: string; map: readonly string[] }[] = [{ name: 'Classic', map: TRACK_1 }];
