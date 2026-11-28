import { ITEMS, effectTime } from '../sim/items';
import type { CarState, ItemKind, PickupEvent } from '../sim/types';

/** How each item looks in the HUD slot and on the touch button. */
export const ITEM_LOOKS: Record<ItemKind, { icon: string; name: string; color: string; duration: number }> = {
  bump: { icon: '💥', name: 'BUMP', color: '#ff9500', duration: ITEMS.bumpDuration },
  boost: { icon: '🚀', name: 'BOOST', color: '#30b0ff', duration: ITEMS.boostDuration },
  spark: { icon: '⚡', name: 'SPARK', color: '#ffd60a', duration: ITEMS.sparkDuration },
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

/**
 * Lightning crackle around a car: `count` jagged bolts from `inner` out to about `outer`
 * px from the centre, in sprite space. A new pattern every `frame` (pass e.g. the sim tick
 * divided by a few), the same for the same frame, so it flickers without Math.random.
 */
export function crackle(frame: number, count: number, inner: number, outer: number): { x: number; y: number }[][] {
  let seed = (Math.floor(frame) * 2654435761 + count * 97) >>> 0;
  const rnd = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const bolts: { x: number; y: number }[][] = [];
  const segments = 4;
  for (let i = 0; i < count; i++) {
    const a = ((i + rnd() * 0.8) / count) * Math.PI * 2;
    const len = outer - inner;
    const pts: { x: number; y: number }[] = [];
    for (let k = 0; k <= segments; k++) {
      const r = inner + (len * k) / segments;
      const wobble = k === 0 ? 0 : (rnd() - 0.5) * 0.6;
      // Cars are long: stretch along the sprite's y axis
      pts.push({ x: Math.cos(a + wobble) * r * 0.75, y: Math.sin(a + wobble) * r });
    }
    bolts.push(pts);
  }
  return bolts;
}
