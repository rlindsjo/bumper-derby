import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { AI_LOOKS, CAR_DRAW_WIDTH, PLAYER_LOOK, carDrawSize } from '../src/render/cars';

const xml = readFileSync(fileURLToPath(new URL('../public/assets/spritesheet_vehicles.xml', import.meta.url)), 'utf8');
const frames = new Map(
  [...xml.matchAll(/name="([^"]+)\.png" x="\d+" y="\d+" width="(\d+)" height="(\d+)"/g)].map((m) => [
    m[1]!,
    { w: Number(m[2]), h: Number(m[3]) },
  ]),
);
const looks = [PLAYER_LOOK, ...AI_LOOKS];

describe('car looks', () => {
  it('uses only frames that exist in the vehicle sheet', () => {
    for (const look of looks) expect(frames.has(look.sprite), look.sprite).toBe(true);
  });

  it('gives every car its own sprite and name', () => {
    expect(new Set(looks.map((l) => l.sprite)).size).toBe(looks.length);
    expect(new Set(looks.map((l) => l.name)).size).toBe(looks.length);
  });

  it('keeps the player the only red car', () => {
    expect(AI_LOOKS.filter((l) => l.sprite.startsWith('car_red'))).toEqual([]);
  });

  it('draws every sprite about as big as the 44 × 25 px collision box, without stretching', () => {
    for (const look of looks) {
      const frame = frames.get(look.sprite)!;
      const { w, h } = carDrawSize(frame);
      expect(w).toBe(CAR_DRAW_WIDTH);
      expect(h / w).toBeCloseTo(frame.h / frame.w);
      expect(h).toBeGreaterThan(36);
      expect(h).toBeLessThanOrEqual(45);
    }
  });
});
