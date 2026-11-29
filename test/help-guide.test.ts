import { describe, expect, it } from 'vitest';
import { ITEM_LOOKS } from '../src/render/items';
import { ITEMS } from '../src/sim/items';
import type { ItemKind } from '../src/sim/types';
import { ARROWS, WASD } from '../src/input/keyboard';
import { AI_NAMES, CAR_CHOICES } from '../src/render/cars';
import { DRIVER_CARS } from '../src/ai/drivers';
import { CAR_CLASS_IDS } from '../src/sim/spec';
import { BOX_MARK, CAR_TYPE_GUIDE, CAR_TYPE_TEXTS, DRIVER_BIOS, DRIVER_GUIDE, ITEM_GUIDE, ITEM_RULES, KEY_GUIDE, keyLabel } from '../src/ui/help-guide';

describe('help: items', () => {
  it('describes every item exactly once', () => {
    const kinds = ITEM_GUIDE.map((e) => e.kind).sort();
    expect(kinds).toEqual((Object.keys(ITEM_LOOKS) as ItemKind[]).sort());
  });

  it('takes its numbers from the tuning constants', () => {
    const entry = (k: ItemKind) => ITEM_GUIDE.find((e) => e.kind === k)!;
    expect(entry('boost').text).toContain(`${ITEMS.boostDuration}\u00a0s`);
    expect(entry('slow').text).toContain(`${Math.round(ITEMS.slowedSpeed * 100)}\u00a0%`);
    expect(entry('train').type).toContain('1 charge');
    expect(entry('oil').type).toContain(`${ITEMS.charges.oil} charges`);
  });

  it('shows the item box as a picture once, in the first rule', () => {
    expect(ITEM_RULES[0]!.split(BOX_MARK)).toHaveLength(2);
    expect(ITEM_RULES.slice(1).join('')).not.toContain(BOX_MARK);
  });

  it('has no empty texts', () => {
    for (const e of ITEM_GUIDE) {
      expect(e.type && e.text && e.tip, e.kind).toBeTruthy();
    }
  });
});

describe('help: keys', () => {
  it('prints key codes as they are labelled on the keyboard', () => {
    expect(keyLabel('KeyW')).toBe('W');
    expect(keyLabel('ArrowLeft')).toBe('←');
    expect(keyLabel('Digit1')).toBe('1');
    expect(keyLabel('Space')).toBe('Space');
  });

  it('lists the keys the game actually reads', () => {
    const all = KEY_GUIDE.map((e) => e.keys).join(' ');
    for (const map of [ARROWS, WASD]) {
      for (const code of Object.values(map)) expect(all).toContain(keyLabel(code));
    }
  });
});

describe('help: drivers', () => {
  it('presents every computer driver once, in their own car', () => {
    const names = Object.values(AI_NAMES).flat();
    expect(DRIVER_GUIDE.map((d) => d.name).sort()).toEqual([...names].sort());
    for (const d of DRIVER_GUIDE) {
      const car = CAR_CHOICES.find((c) => c.sprite === d.sprite)!;
      expect(AI_NAMES[car.colour][car.shape - 1], d.sprite).toBe(d.name);
    }
  });

  it('has a short bio for each driver and none for drivers that do not exist', () => {
    expect(Object.keys(DRIVER_BIOS).sort()).toEqual(Object.values(AI_NAMES).flat().sort());
    for (const d of DRIVER_GUIDE) {
      expect(d.bio, d.name).toBeTruthy();
      expect(d.bio.length, d.name).toBeLessThanOrEqual(120);
    }
  });
});

describe('help: car types', () => {
  it('presents every car type once, in menu order, with a text and a tip', () => {
    expect(CAR_TYPE_GUIDE.map((e) => e.id)).toEqual(CAR_CLASS_IDS);
    expect(Object.keys(CAR_TYPE_TEXTS).sort()).toEqual([...CAR_CLASS_IDS].sort());
    for (const e of CAR_TYPE_GUIDE) expect(e.name && e.blurb && e.text && e.tip, e.id).toBeTruthy();
  });

  it('names each computer driver under the type they race', () => {
    const listed = CAR_TYPE_GUIDE.flatMap((e) => e.drivers.map((n) => [n, e.id]));
    expect(Object.fromEntries(listed)).toEqual(DRIVER_CARS);
    expect(listed).toHaveLength(Object.keys(DRIVER_CARS).length);
  });
});
