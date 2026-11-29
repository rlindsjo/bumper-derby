import { describe, expect, it } from 'vitest';
import { ITEM_LOOKS } from '../src/render/items';
import { ITEMS } from '../src/sim/items';
import type { ItemKind } from '../src/sim/types';
import { ARROWS, WASD } from '../src/input/keyboard';
import { ITEM_GUIDE, KEY_GUIDE, keyLabel } from '../src/ui/help-guide';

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
