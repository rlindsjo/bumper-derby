import type { DriverInput } from '../sim/types';

export type TouchButton = 'left' | 'right' | 'brake' | 'gas' | 'bump';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Which button a finger at (x, y) presses. The whole screen is active, not just the drawn
 * buttons: the left half steers, the right half is the pedals, and within a half the
 * nearest button wins. Thumbs can then slide between buttons and still hit them when they
 * drift off the drawn shapes. Returns undefined when that half has no button.
 */
export function pickButton(
  x: number,
  y: number,
  screenWidth: number,
  buttons: ReadonlyMap<TouchButton, Rect>,
): TouchButton | undefined {
  const leftHalf = x < screenWidth / 2;
  let best: TouchButton | undefined;
  let bestDist = Infinity;
  for (const [id, r] of buttons) {
    const cx = r.x + r.width / 2;
    if (cx < screenWidth / 2 !== leftHalf) continue;
    const d = Math.hypot(x - cx, y - (r.y + r.height / 2));
    if (d < bestDist) {
      bestDist = d;
      best = id;
    }
  }
  return best;
}

export function inputFromButtons(pressed: Iterable<TouchButton>): DriverInput {
  const set = new Set(pressed);
  const left = set.has('left');
  const right = set.has('right');
  return {
    throttle: set.has('gas'),
    brake: set.has('brake'),
    steer: left === right ? 0 : left ? -1 : 1,
    bump: set.has('bump'),
  };
}

/**
 * On-screen buttons: left/right bottom-left, brake/gas bottom-right, bump mode above them.
 * Buttons are DOM elements inside `root` (positioned by CSS); fingers are tracked with
 * Pointer Events on `root`, which covers the whole screen.
 */
export class TouchControls {
  /** pointerId → button currently under that finger */
  private readonly fingers = new Map<number, TouchButton | undefined>();
  private readonly elements: ReadonlyMap<TouchButton, HTMLElement>;
  private rects = new Map<TouchButton, Rect>();

  constructor(private readonly root: HTMLElement) {
    const ids: TouchButton[] = ['left', 'right', 'brake', 'gas', 'bump'];
    this.elements = new Map(ids.map((id) => [id, root.querySelector<HTMLElement>(`[data-button="${id}"]`)!]));

    root.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return;
      root.setPointerCapture(e.pointerId);
      this.measure(); // cheap, and always matches the current layout (rotation, resize)
      this.fingers.set(e.pointerId, this.pick(e));
      this.update();
    });
    root.addEventListener('pointermove', (e) => {
      if (!this.fingers.has(e.pointerId)) return;
      this.fingers.set(e.pointerId, this.pick(e));
      this.update();
    });
    const release = (e: PointerEvent): void => {
      this.fingers.delete(e.pointerId);
      this.update();
    };
    root.addEventListener('pointerup', release);
    root.addEventListener('pointercancel', release);
    window.addEventListener('blur', () => {
      this.fingers.clear();
      this.update();
    });
  }

  /** Show the buttons (only done on touch devices, so desktops keep a clean screen). */
  show(): void {
    this.root.hidden = false;
  }

  /** Show how many bump mode charges are left and whether it is running. */
  setBump(charges: number, active: boolean): void {
    const el = this.elements.get('bump')!;
    const label = String(charges);
    if (el.dataset.charges !== label) el.dataset.charges = label;
    el.classList.toggle('empty', charges === 0 && !active);
    el.classList.toggle('active', active);
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  read(): DriverInput {
    return inputFromButtons(this.pressed());
  }

  private pressed(): TouchButton[] {
    return [...this.fingers.values()].filter((b): b is TouchButton => b !== undefined);
  }

  private pick(e: PointerEvent): TouchButton | undefined {
    return pickButton(e.clientX, e.clientY, window.innerWidth, this.rects);
  }

  private measure(): void {
    this.rects = new Map([...this.elements].map(([id, el]) => [id, el.getBoundingClientRect()]));
  }

  private update(): void {
    const pressed = new Set(this.pressed());
    for (const [id, el] of this.elements) el.classList.toggle('pressed', pressed.has(id));
  }
}
