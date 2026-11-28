/** How a car looks: a frame in the Kenney vehicle sheet and the name shown in the results. */
export interface CarLook {
  sprite: string;
  name: string;
}

/** The player's car. */
export const PLAYER_LOOK: CarLook = { sprite: 'car_red_small_1', name: 'You' };

/**
 * Computer cars in grid order: first every colour except the player's red, then the
 * colours again in another body shape.
 */
export const AI_LOOKS: readonly CarLook[] = [
  { sprite: 'car_blue_small_3', name: 'Blue' },
  { sprite: 'car_green_small_3', name: 'Green' },
  { sprite: 'car_yellow_small_2', name: 'Yellow' },
  { sprite: 'car_black_small_4', name: 'Black' },
  { sprite: 'car_blue_small_5', name: 'Blue 2' },
  { sprite: 'car_green_small_1', name: 'Green 2' },
  { sprite: 'car_yellow_small_4', name: 'Yellow 2' },
];

/** Width of every car sprite on screen, matching the 44 × 25 px collision box (`CAR` in sim/car.ts). */
export const CAR_DRAW_WIDTH = 25;

/**
 * On-screen size of a sprite frame: all cars are drawn equally wide, so the shorter body
 * shapes stay a bit shorter instead of being stretched.
 */
export function carDrawSize(frame: { w: number; h: number }): { w: number; h: number } {
  return { w: CAR_DRAW_WIDTH, h: (frame.h * CAR_DRAW_WIDTH) / frame.w };
}
