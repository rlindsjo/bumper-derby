import type { Atlas } from './atlas';

/** How a car looks: a frame in the Kenney vehicle sheet and the name shown in the results. */
export interface CarLook {
  sprite: string;
  name: string;
}

/** Paint colours in the Kenney vehicle sheet, each comes in body shapes 1–5. */
export const CAR_COLOURS = ['red', 'blue', 'green', 'yellow', 'black'] as const;
export type CarColour = (typeof CAR_COLOURS)[number];
export const CAR_SHAPES = 5;

/** One entry of the menu's car picker. */
export interface CarChoice {
  sprite: string;
  colour: CarColour;
  shape: number;
  /** Shown in the picker, e.g. "Red 1". */
  label: string;
}

const capitalise = (s: string): string => s[0]!.toUpperCase() + s.slice(1);
const sprite = (colour: CarColour, shape: number): string => `car_${colour}_small_${shape}`;

/** Every car the player can pick, colour by colour; the first (red 1) is the default. */
export const CAR_CHOICES: readonly CarChoice[] = CAR_COLOURS.flatMap((colour) =>
  Array.from({ length: CAR_SHAPES }, (_, i) => ({
    sprite: sprite(colour, i + 1),
    colour,
    shape: i + 1,
    label: `${capitalise(colour)} ${i + 1}`,
  })),
);

/** Most computer cars in a race: two rounds through the four colours the player isn't driving. */
export const MAX_AI_CARS = 7;

/** Order in which the computer cars get their colours, and each colour's body shapes by preference. */
const AI_COLOURS: readonly CarColour[] = ['blue', 'green', 'yellow', 'black', 'red'];
const AI_SHAPES: Record<CarColour, readonly number[]> = {
  blue: [3, 5, 1, 2, 4],
  green: [3, 1, 5, 2, 4],
  yellow: [2, 4, 1, 3, 5],
  black: [4, 2, 1, 3, 5],
  red: [3, 5, 2, 1, 4],
};

/** Paint colour of each Kenney colour, for map dots. */
export const PAINT: Record<CarColour, string> = {
  red: '#e8453c',
  blue: '#2f8fe8',
  green: '#3fae4a',
  yellow: '#f5c400',
  black: '#3a3a3a',
};

/** Paint colour of a car look, from its sprite name (grey for sprites outside the picker). */
export function paintOf(look: CarLook): string {
  const colour = CAR_COLOURS.find((c) => look.sprite.startsWith(`car_${c}_`));
  return colour ? PAINT[colour] : '#999';
}

/** The player's car for a picker index (out-of-range indices fall back to the default). */
export function playerLook(choice: number): CarLook {
  return { sprite: (CAR_CHOICES[choice] ?? CAR_CHOICES[0]!).sprite, name: 'You' };
}

/**
 * Looks for `count` computer cars in grid order: first one car in every colour except the
 * player's (so the player's car is the only one in its colour), then the colours again in
 * another body shape. With the default red car this gives blue, green, yellow, black, blue 2, …
 */
export function aiLooks(choice: number, count: number): CarLook[] {
  const player = CAR_CHOICES[choice] ?? CAR_CHOICES[0]!;
  const colours = AI_COLOURS.filter((c) => c !== player.colour);
  const looks: CarLook[] = [];
  for (let round = 0; looks.length < count && round < CAR_SHAPES; round++) {
    for (const colour of colours) {
      if (looks.length === count) break;
      const name = capitalise(colour) + (round > 0 ? ` ${round + 1}` : '');
      looks.push({ sprite: sprite(colour, AI_SHAPES[colour][round]!), name });
    }
  }
  return looks;
}

/** Width of every car sprite on screen, matching the 44 × 25 px collision box (`CAR` in sim/car.ts). */
export const CAR_DRAW_WIDTH = 25;

/**
 * On-screen size of a sprite frame: all cars are drawn equally wide, so the shorter body
 * shapes stay a bit shorter instead of being stretched.
 */
export function carDrawSize(frame: { w: number; h: number }): { w: number; h: number } {
  return { w: CAR_DRAW_WIDTH, h: (frame.h * CAR_DRAW_WIDTH) / frame.w };
}

/** Draws a car sprite lying on its side (driving to the right), centred in a menu canvas. */
export function drawCarPreview(canvas: HTMLCanvasElement, vehicles: Atlas, sprite: string): void {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(canvas.clientWidth * dpr);
  canvas.height = Math.round(canvas.clientHeight * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const frame = vehicles.frame(sprite);
  // Rotated, the sprite's height runs along the canvas width
  const scale = Math.min(canvas.width / frame.h, canvas.height / frame.w) * 0.9;
  const w = frame.w * scale;
  const h = frame.h * scale;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(Math.PI / 2);
  vehicles.draw(ctx, sprite, -w / 2, -h / 2, w, h);
  ctx.restore();
}
