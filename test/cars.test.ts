import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CAR_CHOICES, CAR_DRAW_WIDTH, MAX_AI_CARS, PAINT, aiLooks, carDrawSize, paintOf, playerLook } from '../src/render/cars';

const xml = readFileSync(fileURLToPath(new URL('../public/assets/spritesheet_vehicles.xml', import.meta.url)), 'utf8');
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
      { sprite: 'car_blue_small_3', name: 'Blue' },
      { sprite: 'car_green_small_3', name: 'Green' },
      { sprite: 'car_yellow_small_2', name: 'Yellow' },
      { sprite: 'car_black_small_4', name: 'Black' },
      { sprite: 'car_blue_small_5', name: 'Blue 2' },
      { sprite: 'car_green_small_1', name: 'Green 2' },
      { sprite: 'car_yellow_small_4', name: 'Yellow 2' },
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
    expect(aiLooks(7, 3).map((l) => l.name)).toEqual(['Green', 'Yellow', 'Black']); // player is blue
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
