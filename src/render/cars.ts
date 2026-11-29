import type { Difficulty } from '../ai/driver';
import { driverWeight, weightedPick } from '../ai/drivers';
import { nextRandom } from '../sim/random';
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

/** What decides which drivers race: the race's seed (every device draws the same) and difficulty. */
export interface DriverDraw {
  seed: number;
  difficulty: Difficulty;
}

/**
 * Looks for `count` computer cars in grid order, given the human players' car choices (one
 * number for a single player). The drivers are drawn at random from `draw.seed`, tougher ones
 * more likely the harder the race (`driverWeight`). Each pick is from the colours no human drives
 * that have the fewest AI cars yet (so a lone player's car is the only one in its colour); only
 * when those run out from the humans' colours, never in a human's exact car. Each car is named
 * after its driver (`AI_NAMES`), whose profile is `DRIVER_PROFILES[name]`.
 */
export function aiLooks(humans: number | readonly number[], count: number, draw: DriverDraw): CarLook[] {
  const taken = (typeof humans === 'number' ? [humans] : humans).map((c) => CAR_CHOICES[c] ?? CAR_CHOICES[0]!);
  const takenColours = new Set(taken.map((c) => c.colour));
  const used = new Set(taken.map((c) => c.sprite));
  const perColour = new Map<CarColour, number>();
  const rank = (c: CarChoice): number => (takenColours.has(c.colour) ? CAR_CHOICES.length : 0) + (perColour.get(c.colour) ?? 0);
  const rng = { rng: (draw.seed ^ DRAW_SALT) >>> 0 };
  const looks: CarLook[] = [];
  while (looks.length < count) {
    const left = CAR_CHOICES.filter((c) => !used.has(c.sprite));
    if (left.length === 0) break;
    const best = Math.min(...left.map(rank));
    const pick = weightedPick(left.filter((c) => rank(c) === best), (c) => driverWeight(driverName(c), draw.difficulty), nextRandom(rng));
    used.add(pick.sprite);
    perColour.set(pick.colour, (perColour.get(pick.colour) ?? 0) + 1);
    looks.push({ sprite: pick.sprite, name: driverName(pick) });
  }
  return looks;
}

/** Mixed into the seed so the driver draw doesn't follow the sim's own random numbers. */
const DRAW_SALT = 0x5eed_d71e;
const driverName = (c: CarChoice): string => AI_NAMES[c.colour][c.shape - 1]!;

/**
 * Every car's look in a race: the humans in their chosen cars (the local one named "You"),
 * the AI cars (`aiIds`) in `aiCars` (from `aiLooks`, in the same order). An AI driver whose name a human
 * also uses gets a "2" after it, so every name in the results is distinct.
 */
export function raceLooks(
  players: readonly { id: string; name: string; car: number }[],
  me: string,
  aiIds: readonly string[],
  aiCars: readonly CarLook[],
): Map<string, CarLook> {
  const humanNames = new Set(players.map((p) => (p.id === me ? 'You' : p.name).toLowerCase()));
  const ai = aiCars.map((look) =>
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
