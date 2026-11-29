import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { AI_NAMES, CAR_CHOICES, CAR_COLOURS, CAR_SHAPES, CAR_DRAW_WIDTH, MAX_AI_CARS, PAINT, aiLooks, carDrawSize, paintOf, playerLook, raceLooks } from '../src/render/cars';

const xml = readFileSync(fileURLToPath(new URL('../public/art/spritesheet_vehicles.xml', import.meta.url)), 'utf8');
const frames = new Map(
  [...xml.matchAll(/name="([^"]+)\.png" x="\d+" y="\d+" width="(\d+)" height="(\d+)"/g)].map((m) => [
    m[1]!,
    { w: Number(m[2]), h: Number(m[3]) },
  ]),
);
const choices = CAR_CHOICES.map((_, i) => i);
const colourOf = (sprite: string): string => sprite.split('_')[1]!;

describe('car looks', () => {
  it('offers every small car in the sheet, red 1 first', () => {
    expect(CAR_CHOICES.map((c) => c.sprite).sort()).toEqual([...frames.keys()].filter((n) => /^car_\w+_small_\d$/.test(n)).sort());
    expect(CAR_CHOICES[0]!.sprite).toBe('car_red_small_1');
    expect(CAR_CHOICES[0]!.label).toBe('Red 1');
    expect(new Set(CAR_CHOICES.map((c) => c.label)).size).toBe(CAR_CHOICES.length);
  });

  it('keeps the original grid for the default red car', () => {
    expect(aiLooks(0, MAX_AI_CARS)).toEqual([
      { sprite: 'car_blue_small_3', name: 'McSpeed' },
      { sprite: 'car_green_small_3', name: 'Tailgater' },
      { sprite: 'car_yellow_small_2', name: 'SkidALot' },
      { sprite: 'car_black_small_4', name: 'Shadow' },
      { sprite: 'car_blue_small_5', name: 'Splash' },
      { sprite: 'car_green_small_1', name: 'Pickle' },
      { sprite: 'car_yellow_small_4', name: 'Bumblebee' },
    ]);
  });

  it('gives the AI cars their own sprites and names, none in the player colour', () => {
    for (const choice of choices) {
      const player = playerLook(choice);
      const ai = aiLooks(choice, MAX_AI_CARS);
      expect(ai).toHaveLength(MAX_AI_CARS);
      const looks = [player, ...ai];
      expect(new Set(looks.map((l) => l.sprite)).size, player.sprite).toBe(looks.length);
      expect(new Set(looks.map((l) => l.name)).size).toBe(looks.length);
      expect(ai.filter((l) => colourOf(l.sprite) === colourOf(player.sprite))).toEqual([]);
    }
  });

  it('returns as many AI looks as asked, a prefix of the full grid', () => {
    expect(aiLooks(7, 0)).toEqual([]);
    expect(aiLooks(7, 3)).toEqual(aiLooks(7, MAX_AI_CARS).slice(0, 3));
    expect(aiLooks(7, 3).map((l) => l.name)).toEqual(['Tailgater', 'SkidALot', 'Shadow']); // player is blue
  });

  it('steers clear of every human car in a multiplayer race', () => {
    // Red 1, blue 1, green 1 and yellow 1: only black is left as a fresh colour
    const humans = [0, 5, 10, 15];
    const ai = aiLooks(humans, 4);
    expect(ai.map((l) => l.name)).toEqual(['Shadow', 'Tarmac', 'Midnight', 'Crowbar']);
    const all = [...humans.map((c) => CAR_CHOICES[c]!.sprite), ...aiLooks(humans, 20).map((l) => l.sprite)];
    expect(new Set(all).size).toBe(all.length);
    // Two humans: the AI first takes the three colours nobody drives
    expect(aiLooks([0, 5], 3).map((l) => colourOf(l.sprite))).toEqual(['green', 'yellow', 'black']);
    expect(aiLooks([3], MAX_AI_CARS)).toEqual(aiLooks(3, MAX_AI_CARS));
  });

  it('has a distinct short driver name for every car', () => {
    const names = CAR_COLOURS.flatMap((c) => AI_NAMES[c]);
    expect(CAR_COLOURS.every((c) => AI_NAMES[c].length === CAR_SHAPES)).toBe(true);
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(names.length);
    for (const name of names) expect(name.length, name).toBeLessThanOrEqual(10);
    expect(names).not.toContain('You');
  });

  it('keeps an AI name apart from a human using the same one', () => {
    const looks = raceLooks([{ id: 'p1', name: 'mcspeed', car: 0 }, { id: 'p2', name: 'Bo', car: 5 }], 'p2', ['ai1']);
    expect(looks.get('p1')!.name).toBe('mcspeed');
    expect(looks.get('ai1')).toEqual({ sprite: 'car_green_small_3', name: 'Tailgater' });
    expect(raceLooks([{ id: 'p1', name: 'McSpeed', car: 0 }], 'x', ['ai1']).get('ai1')!.name).toBe('McSpeed 2');
  });

  it('names the local car "You" and the other humans by name, the AI cars by driver', () => {
    const looks = raceLooks([{ id: 'p1', name: 'Ann', car: 0 }, { id: 'p2', name: 'Bo', car: 5 }], 'p2', ['ai1', 'ai2']);
    expect([...looks]).toEqual([
      ['p1', { sprite: 'car_red_small_1', name: 'Ann' }],
      ['p2', { sprite: 'car_blue_small_1', name: 'You' }],
      ['ai1', { sprite: 'car_green_small_3', name: 'Tailgater' }],
      ['ai2', { sprite: 'car_yellow_small_2', name: 'SkidALot' }],
    ]);
  });

  it('falls back to the default car for an unknown choice', () => {
    expect(playerLook(99)).toEqual({ sprite: 'car_red_small_1', name: 'You' });
    expect(aiLooks(-1, 2)).toEqual(aiLooks(0, 2));
  });

  it('uses only frames that exist in the vehicle sheet', () => {
    for (const choice of choices) {
      for (const look of [playerLook(choice), ...aiLooks(choice, MAX_AI_CARS)]) {
        expect(frames.has(look.sprite), look.sprite).toBe(true);
      }
    }
  });

  it('draws every sprite about as big as the 44 × 25 px collision box, without stretching', () => {
    for (const { sprite } of CAR_CHOICES) {
      const frame = frames.get(sprite)!;
      const { w, h } = carDrawSize(frame);
      expect(w).toBe(CAR_DRAW_WIDTH);
      expect(h / w).toBeCloseTo(frame.h / frame.w);
      expect(h).toBeGreaterThan(36);
      expect(h).toBeLessThanOrEqual(45);
    }
  });

  it('scales to a given width (the results list), keeping the proportions', () => {
    const frame = frames.get(CAR_CHOICES[0]!.sprite)!;
    const { w, h } = carDrawSize(frame, 18);
    expect(w).toBe(18);
    expect(h / w).toBeCloseTo(frame.h / frame.w);
  });
});

describe('map dot colours', () => {
  it('paints each car in its sprite colour', () => {
    expect(paintOf({ sprite: 'car_blue_small_3', name: 'x' })).toBe(PAINT.blue);
    expect(paintOf(playerLook(0))).toBe(PAINT.red);
    for (const choice of CAR_CHOICES) expect(paintOf({ ...choice, name: choice.label })).toBe(PAINT[choice.colour]);
  });

  it('falls back to grey for an unknown sprite', () => {
    expect(paintOf({ sprite: 'truck', name: 'x' })).toBe('#999');
  });
});
