/** Device roll (degrees) that gives full steering lock. */
export const TILT_FULL_LOCK = 25;
/** Roll below this (degrees) counts as straight, so a slightly uneven grip doesn't drift. */
export const TILT_DEADZONE = 3;

const DEG = Math.PI / 180;

/**
 * Analog steering from DeviceOrientation angles, like turning a steering wheel.
 *
 * `beta`/`gamma` are the DeviceOrientationEvent angles (degrees), `screenAngle` is
 * `screen.orientation.angle` (0, 90, 180 or 270; 90 = device turned counter-clockwise).
 * Works whether the device is held upright or lying flat: it looks at how far the "up"
 * direction leans towards the screen's left or right edge.
 * Returns -1 (full left) .. 1 (full right).
 */
export function tiltSteer(beta: number, gamma: number, screenAngle: number): number {
  // World "up" in device coordinates (x = right edge, y = top edge in portrait)
  const ux = -Math.cos(beta * DEG) * Math.sin(gamma * DEG);
  const uy = Math.sin(beta * DEG);
  // Component along the screen's current right-hand direction
  const a = screenAngle * DEG;
  const right = ux * Math.cos(a) - uy * Math.sin(a);
  // Turning right (clockwise) makes "up" lean towards the screen's left edge
  const roll = Math.asin(Math.max(-1, Math.min(1, -right))) / DEG;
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
