import { ARROWS, WASD, type KeyMap } from '../input/keyboard';
import { CAR } from '../sim/car';
import { ITEMS } from '../sim/items';
import type { ItemKind } from '../sim/types';

/** One entry in the help overlay's item list. */
export interface ItemGuideEntry {
  kind: ItemKind;
  /** What kind of item it is, e.g. "Contact charge". */
  type: string;
  /** What it does, in a sentence or two. */
  text: string;
  /** A tip on when to use it. */
  tip: string;
}

const pct = (share: number): string => `${Math.round(share * 100)}\u00a0%`;
const s = (seconds: number): string => `${seconds}\u00a0s`;
const charges = (kind: ItemKind): string => {
  const n = ITEMS.charges[kind];
  return n === 1 ? '1 charge' : `${n} charges`;
};

/** Page order: the everyday items first, the contact charges together, the train last. */
export const ITEM_GUIDE: readonly ItemGuideEntry[] = [
  {
    kind: 'boost',
    type: `Speed · ${charges('boost')}`,
    text: `${s(ITEMS.boostDuration)} of rocket thrust, up to ${pct(CAR.boostMaxSpeed / CAR.maxSpeed)} of normal top speed, on or off the road. It drives you even without the gas pedal.`,
    tip: 'Save it for a long straight, or to get back onto the road after a spin.',
  },
  {
    kind: 'bump',
    type: `Ram · ${charges('bump')}`,
    text: `For ${s(ITEMS.bumpDuration)} or until your first hit, any car you bump goes into a long skid and is shoved away hard.`,
    tip: 'Fire it just before you catch the car in front. Two cars in bump mode both fly.',
  },
  {
    kind: 'oil',
    type: `Drop · ${charges('oil')}`,
    text: `Drops an oil slick behind you. The first car into it skids for ${s(ITEMS.oilSkid)} and spins, harder the faster it goes.`,
    tip: `Drop it in front of someone tailing you. Unhit, it stays about a lap (${s(ITEMS.dropLife)}), so watch out next time round.`,
  },
  {
    kind: 'sand',
    type: `Drop · ${charges('sand')}`,
    text: `Drops a sand heap behind you. The first car into it is bogged down to ${pct(ITEMS.sandedSpeed)} of top speed for ${s(ITEMS.sandedDuration)}, boost or not.`,
    tip: 'Works best in a narrow spot or the racing line out of a bend.',
  },
  {
    kind: 'spark',
    type: `Contact charge · ${charges('spark')}`,
    text: `Arms your car with crackling electricity for ${s(ITEMS.sparkDuration)}. The first car you touch, or that touches you, gets ${s(ITEMS.shockDuration)} of wild, jerking steering.`,
    tip: 'Any touch will do, however soft: arm it when a car is right in front of or behind you.',
  },
  {
    kind: 'reverse',
    type: `Contact charge · ${charges('reverse')}`,
    text: `Arms your car for ${s(ITEMS.reverseDuration)}. The first car you touch, or that touches you, has left and right swapped for ${s(ITEMS.reversedDuration)}.`,
    tip: 'Nastiest just before a bend.',
  },
  {
    kind: 'slow',
    type: `Contact charge · ${charges('slow')}`,
    text: `Arms your car with green goo for ${s(ITEMS.slowDuration)}. The first car you touch, or that touches you, crawls at ${pct(ITEMS.slowedSpeed)} of top speed for ${s(ITEMS.slowedDuration)}.`,
    tip: 'Also a good shield: arm it when someone is about to ram you.',
  },
  {
    kind: 'train',
    type: `Rare · ${charges('train')}`,
    text: `You turn into an express train for ${s(ITEMS.trainDuration)}, running on rails along the track at ${pct(ITEMS.trainSpeed / CAR.maxSpeed)} of top speed. Steering only moves you sideways, and every car in the way is flung aside.`,
    tip: 'Never for the leader: the further back you are, the likelier it is to come out of a box.',
  },
];

/** General rules shown above the list. */
export const ITEM_RULES: readonly string[] = [
  `Drive through a ? box to get a random item. The boxes come back after ${s(ITEMS.boxRespawn)}.`,
  'You hold one item at a time: a new box replaces what you had, unused charges and all.',
  'One press of the item key or button uses one charge.',
];

/** A KeyboardEvent.code as printed on the key: 'KeyW' → 'W', 'ArrowUp' → '↑'. */
export function keyLabel(code: string): string {
  const arrows: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
  if (arrows[code]) return arrows[code];
  if (code.startsWith('Key') || code.startsWith('Digit')) return code.replace(/^(Key|Digit)/, '');
  return code;
}

/** One line in the controls table: what to press and what it does. */
export interface ControlEntry {
  keys: string;
  action: string;
}

const both = (pick: (m: KeyMap) => string): string => `${keyLabel(pick(ARROWS))} or ${keyLabel(pick(WASD))}`;

/** Keyboard controls, from the key maps so they can't drift apart. */
export const KEY_GUIDE: readonly ControlEntry[] = [
  { keys: both((m) => m.throttle), action: 'Gas' },
  { keys: both((m) => m.brake), action: 'Brake / reverse' },
  { keys: `${both((m) => m.left)} · ${both((m) => m.right)}`, action: 'Steer' },
  { keys: keyLabel(ARROWS.useItem), action: 'Use item' },
  { keys: 'Enter', action: 'Start race (in the menu)' },
  { keys: 'Esc', action: 'Back to the menu (or close this help)' },
  { keys: '?', action: 'This help (in the menu)' },
  { keys: 'R', action: 'Race again (after the finish)' },
  { keys: 'G', action: 'Debug view' },
];

/** On-screen controls on phones and tablets. */
export const TOUCH_GUIDE: readonly ControlEntry[] = [
  { keys: 'Wheel', action: 'Hold the left or right half to steer (or pick Tilt in the menu)' },
  { keys: 'Right pedal', action: 'Gas' },
  { keys: 'Left pedal', action: 'Brake / reverse' },
  { keys: 'Round button', action: 'Use item' },
  { keys: 'Minimap', action: 'Tap for the debug view' },
];
