import { describe, expect, it } from 'vitest';
import { ITEM_LOOKS } from '../src/render/items';
import { ITEMS } from '../src/sim/items';
import type { ItemKind } from '../src/sim/types';
import { ITEM_GUIDE } from '../src/ui/item-guide';

describe('items page', () => {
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
