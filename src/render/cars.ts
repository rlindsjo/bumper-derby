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

/**
 * Each computer car's driver, by colour and body shape (index 0 is shape 1), so the same car
 * always has the same driver. At most 10 characters, to fit the results list.
 */
export const AI_NAMES: Record<CarColour, readonly string[]> = {
  blue: ['Frosty', 'Big Wave', 'McSpeed', 'Captain Q', 'Splash'],
  green: ['Pickle', 'Cactus', 'Tailgater', 'Gecko', 'Leapfrog'],
  yellow: ['Sunny', 'SkidALot', 'Mustard', 'Bumblebee', 'Taxi Tom'],
  black: ['Midnight', 'Tarmac', 'Crowbar', 'Shadow', 'Nitro'],
  red: ['Ketchup', 'Sizzle', 'Hothead', 'Scorcher', 'Redline'],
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
 * Looks for `count` computer cars in grid order, given the human players' car choices (one
 * number for a single player). First one car in every colour no human drives (so a lone
 * player's car is the only one in its colour), then those colours again in other body shapes;
 * only then the humans' colours, never in a human's exact car. Each is named after its driver
 * (`AI_NAMES`); with the default red car this gives McSpeed, Tailgater, SkidALot, Shadow, …
 */
export function aiLooks(humans: number | readonly number[], count: number): CarLook[] {
  const taken = (typeof humans === 'number' ? [humans] : humans).map((c) => CAR_CHOICES[c] ?? CAR_CHOICES[0]!);
  const takenColours = new Set(taken.map((c) => c.colour));
  const takenSprites = new Set(taken.map((c) => c.sprite));
  const looks: CarLook[] = [];
  for (const group of [AI_COLOURS.filter((c) => !takenColours.has(c)), AI_COLOURS.filter((c) => takenColours.has(c))]) {
    for (let round = 0; round < CAR_SHAPES; round++) {
      for (const colour of group) {
        if (looks.length === count) return looks;
        const shape = AI_SHAPES[colour][round]!;
        const s = sprite(colour, shape);
        if (takenSprites.has(s)) continue;
        looks.push({ sprite: s, name: AI_NAMES[colour][shape - 1]! });
      }
    }
  }
  return looks;
}

/**
 * Every car's look in a race: the humans in their chosen cars (the local one named "You"),
 * the AI cars (`aiIds`, in grid order) in the looks left over. An AI driver whose name a human
 * also uses gets a "2" after it, so every name in the results is distinct.
 */
export function raceLooks(
  players: readonly { id: string; name: string; car: number }[],
  me: string,
  aiIds: readonly string[],
): Map<string, CarLook> {
  const humanNames = new Set(players.map((p) => (p.id === me ? 'You' : p.name).toLowerCase()));
  const ai = aiLooks(players.map((p) => p.car), aiIds.length).map((look) =>
    humanNames.has(look.name.toLowerCase()) ? { ...look, name: `${look.name} 2` } : look,
  );
  return new Map([
    ...players.map((p) => [p.id, { sprite: (CAR_CHOICES[p.car] ?? CAR_CHOICES[0]!).sprite, name: p.id === me ? 'You' : p.name }] as const),
    ...aiIds.map((id, i) => [id, ai[i]!] as const),
  ]);
}

/** Width of every car sprite on screen, matching the 44 × 25 px collision box (`CAR` in sim/car.ts). */
export const CAR_DRAW_WIDTH = 25;

/**
 * On-screen size of a sprite frame: all cars are drawn equally wide, so the shorter body
 * shapes stay a bit shorter instead of being stretched.
 */
export function carDrawSize(frame: { w: number; h: number }, width = CAR_DRAW_WIDTH): { w: number; h: number } {
  return { w: width, h: (frame.h * width) / frame.w };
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
