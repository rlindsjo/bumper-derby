import { ITEMS, effectTime } from '../sim/items';
import type { CarState, ItemKind, PickupEvent } from '../sim/types';

/** How each item looks in the HUD slot and on the touch button. */
export const ITEM_LOOKS: Record<ItemKind, { icon: string; name: string; color: string; duration: number }> = {
  bump: { icon: '💥', name: 'BUMP', color: '#ff9500', duration: ITEMS.bumpDuration },
  boost: { icon: '🚀', name: 'BOOST', color: '#30b0ff', duration: ITEMS.boostDuration },
};

/** What the HUD item slot shows for a car. */
export interface ItemSlotView {
  /** Item held, or whose effect is still running after its last charge; null = empty slot. */
  kind: ItemKind | null;
  /** Charges left to use. */
  charges: number;
  /** Share of the running effect left, 1 → 0; 0 when nothing is running. */
  active: number;
}

export function itemSlot(car: CarState): ItemSlotView {
  // The effect that is running, if any
  const running = (Object.keys(ITEM_LOOKS) as ItemKind[]).find((k) => effectTime(car, k) > 0) ?? null;
  const kind = car.item ?? running;
  const active = running !== null && running === kind ? effectTime(car, running) / ITEM_LOOKS[running].duration : 0;
  return { kind, charges: car.item ? car.charges : 0, active: Math.min(active, 1) };
}

/** Boost flame size (sprite px) for the seconds of boost left: flickers, and dies down at the end. */
export function boostFlame(secondsLeft: number): { length: number; width: number } {
  const fade = Math.min(Math.max(secondsLeft / 0.3, 0), 1);
  const flicker = 0.8 + 0.2 * Math.sin(secondsLeft * 70) * Math.sin(secondsLeft * 23);
  return { length: 30 * fade * flicker, width: 14 * (0.5 + 0.5 * fade) };
}

/** Seconds an item box takes to grow back in at the end of its respawn time. */
export const BOX_GROW = 0.4;

/** Drawing scale of an item box (0 = not drawn) from its respawn time left. */
export function boxScale(respawn: number): number {
  if (respawn <= 0) return 1;
  return respawn >= BOX_GROW ? 0 : 1 - respawn / BOX_GROW;
}

/** The local car's item box pickup this tick, if any (for the pickup chime). */
export function localPickup(events: readonly PickupEvent[], localId: string): PickupEvent | null {
  return events.find((e) => e.car === localId) ?? null;
}
