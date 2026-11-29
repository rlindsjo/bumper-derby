import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DIFFICULTIES, type Difficulty } from '../src/ai/driver';
import { toughness } from '../src/ai/drivers';
import {
  AI_NAMES, CAR_CHOICES, CAR_COLOURS, CAR_SHAPES, CAR_DRAW_WIDTH, MAX_AI_CARS, PAINT, aiLooks, carDrawSize, paintOf, playerLook, raceLooks,
  type CarColour, type DriverDraw,
} from '../src/render/cars';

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

  const draw = (seed: number, difficulty: Difficulty = 'normal'): DriverDraw => ({ seed, difficulty });
  const seeds = Array.from({ length: 40 }, (_, i) => i * 7919 + 1);

  it('draws the same drivers for the same race on every device, other drivers for other races', () => {
    expect(aiLooks(0, MAX_AI_CARS, draw(42))).toEqual(aiLooks(0, MAX_AI_CARS, draw(42)));
    const grids = new Set(seeds.map((seed) => aiLooks(0, MAX_AI_CARS, draw(seed)).map((l) => l.name).join()));
    expect(grids.size).toBeGreaterThan(seeds.length * 0.9);
    // Every driver turns up sometimes (none is in the player's red here, so 20 candidates)
    const met = new Set(seeds.flatMap((seed) => aiLooks(0, MAX_AI_CARS, draw(seed)).map((l) => l.name)));
    expect(met).toEqual(new Set(CAR_COLOURS.filter((c) => c !== 'red').flatMap((c) => AI_NAMES[c])));
  });

  it('gives the AI cars their own sprites and names, none in the player colour', () => {
    for (const choice of choices) {
      for (const seed of seeds.slice(0, 5)) {
        const player = playerLook(choice);
        const ai = aiLooks(choice, MAX_AI_CARS, draw(seed));
        expect(ai).toHaveLength(MAX_AI_CARS);
        const looks = [player, ...ai];
        expect(new Set(looks.map((l) => l.sprite)).size, player.sprite).toBe(looks.length);
        expect(new Set(looks.map((l) => l.name)).size).toBe(looks.length);
        expect(ai.filter((l) => colourOf(l.sprite) === colourOf(player.sprite))).toEqual([]);
        for (const look of ai) expect(AI_NAMES[colourOf(look.sprite) as CarColour]).toContain(look.name);
      }
    }
  });

  it('spreads the AI cars over the colours: one of each before any second', () => {
    for (const seed of seeds) {
      const colours = aiLooks(0, MAX_AI_CARS, draw(seed)).map((l) => colourOf(l.sprite));
      expect(new Set(colours.slice(0, 4)).size).toBe(4);
      for (const c of new Set(colours)) expect(colours.filter((x) => x === c).length).toBeLessThanOrEqual(2);
    }
  });

  it('returns as many AI looks as asked, a prefix of the full grid', () => {
    expect(aiLooks(7, 0, draw(3))).toEqual([]);
    expect(aiLooks(7, 3, draw(3))).toEqual(aiLooks(7, MAX_AI_CARS, draw(3)).slice(0, 3));
  });

  it('steers clear of every human car in a multiplayer race', () => {
    // Red 1, blue 1, green 1 and yellow 1: only black is left as a fresh colour
    const humans = [0, 5, 10, 15];
    for (const seed of seeds.slice(0, 5)) {
      const ai = aiLooks(humans, 4, draw(seed));
      expect(ai.map((l) => colourOf(l.sprite))).toEqual(['black', 'black', 'black', 'black']);
      const all = [...humans.map((c) => CAR_CHOICES[c]!.sprite), ...aiLooks(humans, 20, draw(seed)).map((l) => l.sprite)];
      expect(all).toHaveLength(24);
      expect(new Set(all).size).toBe(all.length);
      // Two humans: the AI first takes the three colours nobody drives
      expect(aiLooks([0, 5], 3, draw(seed)).map((l) => colourOf(l.sprite)).sort()).toEqual(['black', 'green', 'yellow']);
    }
    expect(aiLooks([3], MAX_AI_CARS, draw(9))).toEqual(aiLooks(3, MAX_AI_CARS, draw(9)));
  });

  it('draws tougher drivers the harder the race', () => {
    const many = Array.from({ length: 300 }, (_, i) => i + 1);
    const meanToughness = (d: Difficulty) => {
      const names = many.flatMap((seed) => aiLooks(0, 4, draw(seed, d)).map((l) => l.name));
      return names.reduce((sum, n) => sum + toughness(n), 0) / names.length;
    };
    const [easy, normal, hard] = DIFFICULTIES.map(meanToughness) as [number, number, number];
    expect(easy).toBeLessThan(normal - 0.003);
    expect(hard).toBeGreaterThan(normal + 0.003);
  });

  it('has a distinct short driver name for every car', () => {
    const names = CAR_COLOURS.flatMap((c) => AI_NAMES[c]);
    expect(CAR_COLOURS.every((c) => AI_NAMES[c].length === CAR_SHAPES)).toBe(true);
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(names.length);
    for (const name of names) expect(name.length, name).toBeLessThanOrEqual(10);
    expect(names).not.toContain('You');
  });

  it('keeps an AI name apart from a human using the same one', () => {
    const mcSpeed = { sprite: 'car_blue_small_3', name: 'McSpeed' };
    const looks = raceLooks([{ id: 'p1', name: 'mcspeed', car: 0 }, { id: 'p2', name: 'Bo', car: 5 }], 'p2', ['ai1'], [mcSpeed]);
    expect(looks.get('p1')!.name).toBe('mcspeed');
    expect(looks.get('ai1')).toEqual({ ...mcSpeed, name: 'McSpeed 2' });
    expect(raceLooks([{ id: 'p1', name: 'Ann', car: 0 }], 'x', ['ai1'], [mcSpeed]).get('ai1')).toEqual(mcSpeed);
  });

  it('names the local car "You" and the other humans by name, the AI cars by driver', () => {
    const ai = [{ sprite: 'car_green_small_3', name: 'Tailgater' }, { sprite: 'car_yellow_small_2', name: 'SkidALot' }];
    const looks = raceLooks([{ id: 'p1', name: 'Ann', car: 0 }, { id: 'p2', name: 'Bo', car: 5 }], 'p2', ['ai1', 'ai2'], ai);
    expect([...looks]).toEqual([
      ['p1', { sprite: 'car_red_small_1', name: 'Ann' }],
      ['p2', { sprite: 'car_blue_small_1', name: 'You' }],
      ['ai1', { sprite: 'car_green_small_3', name: 'Tailgater' }],
      ['ai2', { sprite: 'car_yellow_small_2', name: 'SkidALot' }],
    ]);
  });

  it('falls back to the default car for an unknown choice', () => {
    expect(playerLook(99)).toEqual({ sprite: 'car_red_small_1', name: 'You' });
    expect(aiLooks(-1, 2, draw(5))).toEqual(aiLooks(0, 2, draw(5)));
  });

  it('uses only frames that exist in the vehicle sheet', () => {
    for (const choice of choices) {
      for (const look of [playerLook(choice), ...aiLooks(choice, MAX_AI_CARS, draw(choice))]) {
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
