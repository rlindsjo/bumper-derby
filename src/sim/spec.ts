/**
 * How a car is built: what the sim reads per car instead of the `CAR` / `BUMP` constants alone.
 * Every number is a multiplier, 1 = the all-round car (today's tuning). The handling follows
 * from them, a bit like a real car: a heavy car bumps harder and is knocked about less, but the
 * same engine pulls it up to speed more slowly and the same tyres hold it less in a fast bend.
 *
 * Today the menu offers a few fixed classes (`CAR_CLASSES`); the spec is kept as plain numbers so
 * a freely tuned car (e.g. tokens spread over the stats, TODO item 14) can slot in later.
 */
export interface CarSpec {
  /** Weight: car-to-car hits push a heavier car less and its hits push others more. Also divides acceleration and grip. */
  mass: number;
  /** Engine pull; acceleration is power / mass. */
  power: number;
  /** Top speed on the road (`CAR.maxSpeed`). */
  topSpeed: number;
  /** Tyres: how fast sideways sliding is removed, divided by mass. Below the bend's need the car drifts wide. */
  grip: number;
  /** Turn rate (`CAR.turnRate`). */
  steering: number;
}

export const STOCK_SPEC: Readonly<CarSpec> = { mass: 1, power: 1, topSpeed: 1, grip: 1, steering: 1 };

export type CarClassId = 'allround' | 'speedster' | 'heavy' | 'nimble';

export interface CarClass {
  id: CarClassId;
  /** Shown in the menu. */
  name: string;
  /** One line for the menu. */
  blurb: string;
  spec: Readonly<CarSpec>;
}

/**
 * The classes on offer, in menu order. Each wins somewhere and pays for it elsewhere:
 * - speedster: highest top speed, but sluggish off the line and light, so it is knocked about;
 * - heavy: the same top speed, bumps others hard and shrugs hits off, but slow to pick up speed,
 *   brakes later and slides wide in fast bends;
 * - nimble: quick off the line and sharp in the bends, but a lower top speed and light.
 */
export const CAR_CLASSES: readonly CarClass[] = [
  { id: 'allround', name: 'All-rounder', blurb: 'A bit of everything', spec: STOCK_SPEC },
  {
    id: 'speedster', name: 'Speedster', blurb: 'Fastest on the straights, slow to get going, light',
    spec: { mass: 0.85, power: 0.75, topSpeed: 1.08, grip: 0.85, steering: 0.9 },
  },
  {
    id: 'heavy', name: 'Heavy', blurb: 'Bumps hard, shrugs off hits, slow to accelerate, slides in bends',
    spec: { mass: 1.5, power: 1.2, topSpeed: 1, grip: 0.8, steering: 1 },
  },
  {
    id: 'nimble', name: 'Nimble', blurb: 'Quick off the line, grippy and sharp, lower top speed, light',
    spec: { mass: 0.85, power: 1, topSpeed: 0.95, grip: 1.05, steering: 1.2 },
  },
];

export const CAR_CLASS_IDS: readonly CarClassId[] = CAR_CLASSES.map((c) => c.id);

/** The class with this id, or the all-rounder for anything else (e.g. untrusted data). */
export function carClass(id: unknown): CarClass {
  return CAR_CLASSES.find((c) => c.id === id) ?? CAR_CLASSES[0]!;
}
