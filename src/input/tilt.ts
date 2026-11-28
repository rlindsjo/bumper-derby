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
  // World "up" in device coordinates (x = right edge, y = top edge in portrait)
  const ux = -Math.cos(beta * DEG) * Math.sin(gamma * DEG);
  const uy = Math.sin(beta * DEG);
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

/** iOS 13+ only exposes orientation after a permission prompt, which needs a user tap. */
type OrientationEventWithPermission = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<'granted' | 'denied'>;
};

export class Tilt {
  enabled = false;
  private steer = 0;

  constructor() {
    window.addEventListener('deviceorientation', (e) => {
      if (e.beta === null || e.gamma === null) return;
      this.steer = tiltSteer(e.beta, e.gamma, screenAngle());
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
  if (screen.orientation) return screen.orientation.angle;
  // Older iOS Safari: -90/90 instead of screen.orientation
  const legacy = (window as { orientation?: number }).orientation ?? 0;
  return (legacy + 360) % 360;
}
