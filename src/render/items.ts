import { ITEMS, effectTime } from '../sim/items';
import type { CarState, Drop, ItemKind, PickupEvent } from '../sim/types';

/**
 * Reverse icon: a steering wheel inside two circular arrows (there is no emoji for it).
 * 64×64 view box; scales to whatever size it is drawn at.
 */
export const REVERSE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
  '<g fill="none" stroke="#f2f2f7" stroke-linecap="round"><circle cx="32" cy="32" r="14" stroke-width="4.5"/>' +
  '<path d="M18 32H27.5M36.5 32H46M32 36.5V46" stroke-width="4"/></g><circle cx="32" cy="32" r="4.5" fill="#f2f2f7"/>' +
  '<path d="M7.6 23.1A26 26 0 0 1 51.3 14.6M56.4 40.9A26 26 0 0 1 12.7 49.4" fill="none" stroke="#bf5af2" stroke-width="5" stroke-linecap="round"/>' +
  '<path d="M56 19.8L56.2 10.3L46.5 19ZM8 44.2L7.8 53.7L17.5 45Z" fill="#bf5af2" stroke="#bf5af2" stroke-width="2" stroke-linejoin="round"/>' +
  '</svg>';

/** Sand icon: a heap of sand with grains still trickling onto it (there is no emoji for it). */
export const SAND_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
  '<path d="M4 54C12 30 22 24 32 24S52 30 60 54Z" fill="#e0b866" stroke="#8a6420" stroke-width="3" stroke-linejoin="round"/>' +
  '<path d="M16 46C22 36 28 33 34 33" fill="none" stroke="#f6dfa4" stroke-width="3" stroke-linecap="round"/>' +
  '<g fill="#8a6420"><circle cx="24" cy="44" r="2"/><circle cx="38" cy="40" r="2"/><circle cx="46" cy="47" r="2"/><circle cx="31" cy="49" r="2"/></g>' +
  '<g fill="#e0b866" stroke="#8a6420" stroke-width="1.5"><circle cx="32" cy="6" r="2.5"/><circle cx="30" cy="13" r="2.5"/><circle cx="33" cy="19" r="2.5"/></g>' +
  '</svg>';

export interface ItemLook {
  /** Emoji; also the fallback while `svg` is loading. */
  icon: string;
  /** Drawn icon (SVG markup) used instead of the emoji where there is no fitting one. */
  svg?: string;
  name: string;
  color: string;
  /** Seconds one charge's effect runs (for the draining ring). */
  duration: number;
}

/** How each item looks in the HUD slot and on the touch button. */
export const ITEM_LOOKS: Record<ItemKind, ItemLook> = {
  bump: { icon: '💥', name: 'BUMP', color: '#ff9500', duration: ITEMS.bumpDuration },
  boost: { icon: '🚀', name: 'BOOST', color: '#30b0ff', duration: ITEMS.boostDuration },
  spark: { icon: '⚡', name: 'SPARK', color: '#ffd60a', duration: ITEMS.sparkDuration },
  reverse: { icon: '🔄', svg: REVERSE_SVG, name: 'REVERSE', color: '#bf5af2', duration: ITEMS.reverseDuration },
  slow: { icon: '🐌', name: 'SLOW', color: '#30d158', duration: ITEMS.slowDuration },
  oil: { icon: '🛢️', name: 'OIL', color: '#8e8cff', duration: ITEMS.dropGap },
  sand: { icon: '🏜️', svg: SAND_SVG, name: 'SAND', color: '#e0b866', duration: ITEMS.dropGap },
  train: { icon: '🚂', name: 'EXPRESS', color: '#ff453a', duration: ITEMS.trainDuration },
};

/** Seconds a dropped patch takes to spread out, and to dry up at the end of its life. */
export const DROP_SPREAD = 0.25;
export const DROP_DRY = 3;

/**
 * Size and opacity of a patch on the track from its life left: it spreads out when dropped
 * and fades away over its last seconds (a hint that it is about to go).
 */
export function dropFade(life: number): { scale: number; alpha: number } {
  const age = ITEMS.dropLife - life;
  const scale = age < DROP_SPREAD ? 0.3 + 0.7 * (age / DROP_SPREAD) : 1;
  return { scale, alpha: Math.min(Math.max(life / DROP_DRY, 0), 1) };
}

/**
 * Outline of a patch as overlapping circles (world px, around its centre): a big middle
 * and `lobes` bulges, picked from the patch's seed so every peer draws the same splat.
 * Everything stays within `ITEMS.dropRadius` (plus a few px), which is what cars hit.
 */
export function dropBlobs(drop: Pick<Drop, 'seed'>, lobes = 6): { x: number; y: number; r: number }[] {
  let seed = Math.floor(drop.seed * 2 ** 32) >>> 0;
  const rnd = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const R = ITEMS.dropRadius;
  const turn = rnd() * Math.PI * 2;
  const blobs = [{ x: 0, y: 0, r: R * 0.72 }];
  for (let i = 0; i < lobes; i++) {
    const a = turn + ((i + (rnd() - 0.5) * 0.6) / lobes) * Math.PI * 2;
    const r = R * (0.28 + 0.2 * rnd());
    const d = R - r + (rnd() - 0.5) * 4; // the lobe's outer edge sits around R
    blobs.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, r });
  }
  return blobs;
}

/**
 * Green goo blobs dripping round a car armed with slow (sprite space): they bulge and
 * shrink slowly, and blink during the last half second. Empty = not drawn this frame.
 */
export function gooBlobs(secondsLeft: number, count = 7): { x: number; y: number; r: number }[] {
  if (secondsLeft <= 0 || (secondsLeft < 0.5 && Math.floor(secondsLeft * 16) % 2 === 1)) return [];
  const blobs: { x: number; y: number; r: number }[] = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 - secondsLeft * 0.8; // creeps round, slowly
    const bulge = 0.5 + 0.5 * Math.sin(secondsLeft * 4 + i * 2.1);
    blobs.push({ x: Math.cos(a) * 22, y: Math.sin(a) * 30, r: 4 + 3 * bulge });
  }
  return blobs;
}

/** An SVG as an image URL (for `Image.src` and canvas drawing). */
export function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Where the two circular arrows around a car armed with reverse are (sprite space, radians):
 * they spin round the car, and blink during the last half second. Empty = not drawn this frame.
 */
export function reverseArrows(secondsLeft: number): { start: number; end: number }[] {
  if (secondsLeft <= 0 || (secondsLeft < 0.5 && Math.floor(secondsLeft * 16) % 2 === 1)) return [];
  const turn = -secondsLeft * 5; // time runs down, so this spins clockwise
  return [0, Math.PI].map((base) => ({ start: base + turn, end: base + turn + 2.1 }));
}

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

/** Draws an item box centred on the origin, `half` px from the centre to each edge (the font is set here). */
export function drawItemBox(ctx: CanvasRenderingContext2D, half: number): void {
  const fill = ctx.createLinearGradient(-half, -half, half, half);
  fill.addColorStop(0, 'rgba(255, 214, 10, 0.9)');
  fill.addColorStop(0.5, 'rgba(255, 55, 95, 0.9)');
  fill.addColorStop(1, 'rgba(48, 176, 255, 0.9)');
  ctx.fillStyle = fill;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.lineWidth = (half * 3) / 14; // 3 px at the in-race size
  ctx.beginPath();
  ctx.roundRect(-half, -half, half * 2, half * 2, (half * 6) / 14);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold ${half * 1.5}px system-ui, sans-serif`;
  ctx.fillText('?', 0, half / 14);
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

/** Cars that turned into an express train this tick (for the horn). */
export function trainsBoarded(cars: readonly CarState[]): CarState[] {
  // A fresh train has its full time: it is only counted down from the next tick on
  return cars.filter((c) => c.trainTime === ITEMS.trainDuration);
}

/** Seconds the local car's HUD shows "ALL ABOARD!" after it turned into a train. */
export const ALL_ABOARD_TIME = 1.2;

/** True while the HUD should show "ALL ABOARD!" for this car. */
export function allAboard(car: CarState): boolean {
  return car.trainTime > ITEMS.trainDuration - ALL_ABOARD_TIME;
}

/**
 * How much of the locomotive is drawn over the car (0..1): it grows in over the first moment
 * and shrinks back into the car over the last, so the change is seen rather than a jump.
 */
export function trainMorph(secondsLeft: number): number {
  if (secondsLeft <= 0) return 0;
  const grow = Math.min((ITEMS.trainDuration - secondsLeft) / 0.15, 1);
  const shrink = Math.min(secondsLeft / 0.2, 1);
  return Math.min(grow, shrink);
}
