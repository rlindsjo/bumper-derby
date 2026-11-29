import { ARROWS, WASD, type KeyMap } from '../input/keyboard';
import { DRIVER_CARS } from '../ai/drivers';
import { AI_NAMES, CAR_CHOICES, type CarColour } from '../render/cars';
import { CAR } from '../sim/car';
import { ITEMS } from '../sim/items';
import { CAR_CLASSES, type CarClassId } from '../sim/spec';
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
    text: `${s(ITEMS.boostDuration)} of rocket thrust, up to ${pct(CAR.boostMaxSpeed / CAR.maxSpeed)} of an all-rounder's top speed, on or off the road. It drives you even without the gas pedal.`,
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
    text: `You turn into an express train for ${s(ITEMS.trainDuration)}, running on rails along the track at ${pct(ITEMS.trainSpeed / CAR.maxSpeed)} of an all-rounder's top speed. Steering only moves you sideways, and every car in the way is flung aside.`,
    tip: 'Never for the leader: the further back you are, the likelier it is to come out of a box.',
  },
];

/** General rules shown above the list. */
/** Stands in an item rule where the help draws a picture of an item box. */
export const BOX_MARK = '{box}';

export const ITEM_RULES: readonly string[] = [
  `Drive through a ${BOX_MARK} box to get a random item. The boxes come back after ${s(ITEMS.boxRespawn)}.`,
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

/** One entry in the help overlay's car type list. */
export interface CarTypeGuideEntry {
  id: CarClassId;
  name: string;
  /** The type's one-liner (`CarClass.blurb`). */
  blurb: string;
  /** What it is like to drive, in a few sentences. */
  text: string;
  /** A tip on how to race it. */
  tip: string;
  /** The computer drivers who race this type. */
  drivers: readonly string[];
}

/** The longer presentation of each car type, keyed by `CAR_CLASSES` id. */
export const CAR_TYPE_TEXTS: Readonly<Record<CarClassId, { text: string; tip: string }>> = {
  allround: {
    text:
      'The trusty family hatchback of the derby, tuned so that nothing about it ever surprises you. ' +
      'It gets off the line briskly, holds the bends faithfully and takes a knock without fuss. ' +
      'Every other car is measured against this one: each beats it somewhere and pays for it elsewhere.',
    tip: 'The car to learn a new track in. With no weakness to hide, you can pick your fights on any part of the lap.',
  },
  speedster: {
    text:
      'A low, wedge-nosed missile with the highest top speed on the grid and a long straight to prove it. ' +
      'The price is paid everywhere else: the engine needs a long run-up to get there, the tyres let go early in fast bends, ' +
      'the steering is a little lazy and the feather-light body is shoved aside by anyone who leans on it.',
    tip: 'Stay clear of the pack at the start and in tight sections, then reel everyone in on the straights. Every bump costs you a run-up.',
  },
  heavy: {
    text:
      'A rolling brick wall with a big engine bolted in. It hits harder than anything else on the track and barely flinches when hit back, ' +
      'so lighter cars bounce off it like pinballs. All that weight takes time to get moving, though, ' +
      'and in a fast bend it wants to carry straight on, sliding wide unless you slow down early.',
    tip: 'Make contact on purpose: lean on rivals in the bends and bully your way through the crowd. Brake before the corner, not in it.',
  },
  nimble: {
    text:
      'A buzzing little go-getter that jumps off the line, turns on a coin and sticks to the road like it is glued down. ' +
      'It gives away a bit of top speed on the long straights, ' +
      'and it is so light that a heavy car can punt it halfway across the track.',
    tip: 'Win it in the corners: dive up the inside where others slide wide, and dodge out of the way of the big cars rather than trading paint.',
  },
};

/** Every car type in menu order, with who races it. */
export const CAR_TYPE_GUIDE: readonly CarTypeGuideEntry[] = CAR_CLASSES.map((c) => ({
  id: c.id,
  name: c.name,
  blurb: c.blurb,
  ...CAR_TYPE_TEXTS[c.id],
  // In the same order as the driver list further down the help
  drivers: CAR_CHOICES.map((d) => AI_NAMES[d.colour][d.shape - 1]!).filter((n) => DRIVER_CARS[n] === c.id),
}));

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

/** One entry in the help overlay's driver list. */
export interface DriverGuideEntry {
  name: string;
  sprite: string;
  colour: CarColour;
  /** A sentence or two about the driver; its driving style (`DRIVER_PROFILES`) loosely follows it. */
  bio: string;
}

/** A short presentation of every computer driver, keyed by `AI_NAMES`. */
export const DRIVER_BIOS: Readonly<Record<string, string>> = {
  Frosty: 'Keeps a cool head and the air conditioning on full. Has never once been seen to sweat.',
  'Big Wave': 'A retired surfer who rides the bends like breakers. Totally stoked about every crash.',
  McSpeed: 'Thinks the brake pedal is a footrest. Usually first into the bend, not always out of it.',
  'Captain Q': 'Races in a captain’s hat and calls the finish line “port”. Nobody knows what the Q stands for.',
  Splash: 'Drives straight through every puddle on purpose. Washes the car afterwards, every time.',
  Pickle: 'Small, green and always in a pickle. Somehow wriggles out of it anyway.',
  Cactus: 'Prickly on and off the track. Bump into Cactus and you’ll feel it.',
  Tailgater: 'Fills your mirrors and stays there. Personal space is not in the rulebook.',
  Gecko: 'Sticks to the road like a lizard to a wall, and naps in the sun between races.',
  Leapfrog: 'Loves to hop past a whole row of cars at once. Croaks with joy when it works.',
  Sunny: 'Waves at the crowd, the marshals and the cars she’s overtaking. Never stops smiling.',
  SkidALot: 'Has never taken a bend without sliding sideways. Calls it style; the tyres call it pain.',
  Mustard: 'Hot-tempered and a bit yellow. Spreads oil like it’s a hot dog.',
  Bumblebee: 'Buzzes around the pack looking for a gap. Small, but has a sting.',
  'Taxi Tom': 'Drives a cab on weekdays and knows every shortcut. Keeps the meter running during races.',
  Midnight: 'Only races after dark, and claims the night is always darkest just before a pass.',
  Tarmac: 'Has spent so long on the road he’s practically part of it. Smells faintly of hot asphalt.',
  Crowbar: 'Pries open any gap, whether there is one or not. Paintwork is just a suggestion.',
  Shadow: 'You won’t hear Shadow coming. You’ll just notice you’re one place further back.',
  Nitro: 'Nobody has seen Nitro drive slowly. Nobody has seen Nitro park, either.',
  Ketchup: 'Always trying to ketch up with the leaders. Won’t stop making that joke.',
  Sizzle: 'Leaves a smell of burnt rubber wherever she goes. Says it’s her perfume.',
  Hothead: 'Takes every bump personally and gets even before the next lap. Count to ten? Never.',
  Scorcher: 'Started in a desert rally and still drives like the sand is on fire.',
  Redline: 'Never changes gear before the needle hits red. Mechanics wince when they hear him.',
};

/** Every computer driver in colour order, each colour's body shapes 1–5. */
export const DRIVER_GUIDE: readonly DriverGuideEntry[] = CAR_CHOICES.map((c) => {
  const name = AI_NAMES[c.colour][c.shape - 1]!;
  return { name, sprite: c.sprite, colour: c.colour, bio: DRIVER_BIOS[name] ?? '' };
});
