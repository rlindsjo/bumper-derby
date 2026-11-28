/** Wheel angle (degrees) that gives full steering lock. */
export const TILT_FULL_LOCK = 20;
/** Roll below this (degrees) counts as straight, so a slightly uneven grip doesn't drift. */
export const TILT_DEADZONE = 3;

/**
 * Below this length the in-screen part of "up" is treated as this long: with the device
 * (nearly) flat the wheel angle is undefined, so it falls back to plain edge tilt there.
 */
const MIN_IN_SCREEN_UP = 0.5;

const DEG = Math.PI / 180;

/**
 * Analog steering from DeviceOrientation angles, like turning a steering wheel.
 *
 * `beta`/`gamma` are the DeviceOrientationEvent angles (degrees), `screenAngle` is
 * `screen.orientation.angle` (0, 90, 180 or 270; 90 = device turned counter-clockwise).
 * Measures the wheel angle in the screen plane, so it is the same whether the device is held
 * upright or leaned back towards the player; when it is nearly flat it becomes edge tilt.
 * Returns -1 (full left) .. 1 (full right).
 */
export function tiltSteer(beta: number, gamma: number, screenAngle: number): number {
  const [ux, uy] = deviceUp(beta, gamma);
  // Components along the screen's current right-hand and up directions
  const a = screenAngle * DEG;
  const right = ux * Math.cos(a) - uy * Math.sin(a);
  const up = ux * Math.sin(a) + uy * Math.cos(a);
  // Turning right (clockwise) makes "up" lean towards the screen's left edge
  const inScreen = Math.max(Math.hypot(right, up), MIN_IN_SCREEN_UP);
  const roll = Math.asin(Math.max(-1, Math.min(1, -right / inScreen))) / DEG;
  const magnitude = Math.max(0, Math.abs(roll) - TILT_DEADZONE) / (TILT_FULL_LOCK - TILT_DEADZONE);
  return Math.sign(roll) * Math.min(1, magnitude);
}

/** World "up" in device coordinates (x = right edge, y = top edge in portrait), in-screen part. */
function deviceUp(beta: number, gamma: number): [number, number] {
  return [-Math.cos(beta * DEG) * Math.sin(gamma * DEG), Math.sin(beta * DEG)];
}

/** In-screen "up" must be at least this long to decide the screen orientation from gravity. */
const MIN_UP_FOR_ORIENTATION = 0.25;

/**
 * Screen angle (0, 90, 180, 270) to use for steering. The browser's value can't be trusted:
 * iPad Safari (desktop mode by default) can report 0 while in landscape, which turns a normal
 * landscape grip into a constant full lock to one side. The OS rotates the screen so that its
 * top points up, so the viewport's aspect plus gravity decides it; when the device is too flat
 * for gravity to tell, the reported angle is used if it fits the aspect, else `previous`.
 */
export function resolveScreenAngle(
  beta: number,
  gamma: number,
  landscape: boolean,
  reported: number,
  previous: number,
): number {
  const [ux, uy] = deviceUp(beta, gamma);
  // Screen "up" is device +y at 0°, +x at 90°, -y at 180°, -x at 270°
  const along = landscape ? ux : uy;
  if (Math.abs(along) >= MIN_UP_FOR_ORIENTATION) {
    if (landscape) return along > 0 ? 90 : 270;
    return along > 0 ? 0 : 180;
  }
  const fits = (angle: number) => (angle % 180 === 90) === landscape;
  if (fits(reported)) return reported;
  if (fits(previous)) return previous;
  return landscape ? 90 : 0;
}

/** iOS 13+ only exposes orientation after a permission prompt, which needs a user tap. */
type OrientationEventWithPermission = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<'granted' | 'denied'>;
};

/** Raw sensor/screen values behind the last tilt reading, for the debug overlay. */
export interface TiltReading {
  beta: number;
  gamma: number;
  /** `screen.orientation.angle` as reported, if present */
  orientationAngle: number | undefined;
  /** legacy `window.orientation`, if present */
  windowOrientation: number | undefined;
  viewportWidth: number;
  viewportHeight: number;
  /** angle actually used for steering (see resolveScreenAngle) */
  usedAngle: number;
  steer: number;
}

/** Debug overlay text for a tilt reading ("-" for values the browser doesn't provide). */
export function tiltDebugLines(r: TiltReading | undefined, enabled: boolean): string[] {
  if (!r) return [`tilt ${enabled ? 'on' : 'off'}: no sensor data`];
  const opt = (v: number | undefined) => (v === undefined ? '-' : String(v));
  return [
    `tilt ${enabled ? 'on' : 'off'}  steer ${r.steer.toFixed(2)}`,
    `beta ${r.beta.toFixed(1)}  gamma ${r.gamma.toFixed(1)}`,
    `screen ${opt(r.orientationAngle)}  window ${opt(r.windowOrientation)}  used ${r.usedAngle}`,
    `viewport ${r.viewportWidth}×${r.viewportHeight}`,
  ];
}

export class Tilt {
  enabled = false;
  /** Latest reading, kept for the debug overlay. */
  last: TiltReading | undefined;
  private steer = 0;
  private angle = 0;

  constructor() {
    window.addEventListener('deviceorientation', (e) => {
      if (e.beta === null || e.gamma === null) return;
      const landscape = window.innerWidth > window.innerHeight;
      this.angle = resolveScreenAngle(e.beta, e.gamma, landscape, screenAngle(), this.angle);
      this.steer = tiltSteer(e.beta, e.gamma, this.angle);
      this.last = {
        beta: e.beta,
        gamma: e.gamma,
        orientationAngle: screen.orientation?.angle,
        windowOrientation: (window as { orientation?: number }).orientation,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        usedAngle: this.angle,
        steer: this.steer,
      };
    });
  }

  /** Tilt needs a secure context (HTTPS or localhost) in current browsers. */
  static get supported(): boolean {
    return window.isSecureContext && 'DeviceOrientationEvent' in window;
  }

  /** Must be called from a tap/click handler (iOS permission prompt). */
  async enable(): Promise<boolean> {
    const event = DeviceOrientationEvent as OrientationEventWithPermission;
    if (event.requestPermission) {
      try {
        if ((await event.requestPermission()) !== 'granted') return false;
      } catch {
        return false;
      }
    }
    this.enabled = true;
    return true;
  }

  read(): number {
    return this.enabled ? this.steer : 0;
  }
}

function screenAngle(): number {
  if (screen.orientation) return (screen.orientation.angle + 360) % 360;
  // Older iOS Safari: -90/90 instead of screen.orientation
  const legacy = (window as { orientation?: number }).orientation ?? 0;
  return (legacy + 360) % 360;
}
