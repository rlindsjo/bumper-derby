import { describe, expect, it } from 'vitest';
import { mergeInputs } from '../src/input/merge';
import { resolveScreenAngle, tiltDebugLines, TILT_DEADZONE, TILT_FULL_LOCK, tiltSteer } from '../src/input/tilt';
import { WHEEL_MAX_TURN, inputFromButtons, pickButton, wheelTurn, type Rect, type TouchButton } from '../src/input/touch';
import { NO_INPUT } from '../src/sim/types';

// 800×400 landscape screen, 100 px buttons along the bottom
const rect = (x: number): Rect => ({ x, y: 280, width: 100, height: 100 });
const buttons = new Map<TouchButton, Rect>([
  ['left', rect(20)],
  ['right', rect(140)],
  ['brake', rect(560)],
  ['gas', rect(680)],
]);
const pick = (x: number, y = 330) => pickButton(x, y, 800, buttons);

describe('touch buttons', () => {
  it('picks the button under the finger', () => {
    expect(pick(70)).toBe('left');
    expect(pick(190)).toBe('right');
    expect(pick(610)).toBe('brake');
    expect(pick(730)).toBe('gas');
  });

  it('picks the nearest button on that side when the finger misses', () => {
    expect(pick(5, 100)).toBe('left');
    expect(pick(390, 200)).toBe('right'); // just left of centre: still steering
    expect(pick(410, 200)).toBe('brake'); // just right of centre: pedals
    expect(pick(799, 0)).toBe('gas');
  });

  it('picks the item button above the pedals from the upper right of the screen', () => {
    const withBump = new Map([...buttons, ['item', { x: 620, y: 160, width: 100, height: 100 }] as const]);
    expect(pickButton(670, 210, 800, withBump)).toBe('item');
    expect(pickButton(780, 20, 800, withBump)).toBe('item');
    expect(pickButton(730, 330, 800, withBump)).toBe('gas');
    expect(pickButton(100, 20, 800, withBump)).toBe('left'); // steering side is unaffected
  });

  it('returns nothing when no buttons are known yet', () => {
    expect(pickButton(100, 100, 800, new Map())).toBeUndefined();
  });

  it('turns pressed buttons into a DriverInput', () => {
    expect(inputFromButtons([])).toEqual(NO_INPUT);
    expect(inputFromButtons(['left', 'gas'])).toEqual({ throttle: true, brake: false, steer: -1, useItem: false });
    expect(inputFromButtons(['right', 'brake'])).toEqual({ throttle: false, brake: true, steer: 1, useItem: false });
    expect(inputFromButtons(['gas', 'item']).useItem).toBe(true);
    // Both steering buttons cancel out
    expect(inputFromButtons(['left', 'right']).steer).toBe(0);
  });
});

describe('tilt steering', () => {
  it('is straight when level and inside the deadzone', () => {
    expect(tiltSteer(0, 0, 0)).toBe(0);
    // Flat on a table, so edge tilt counts double (see MIN_IN_SCREEN_UP)
    expect(tiltSteer(0, TILT_DEADZONE / 2 - 0.5, 0)).toBe(0);
    expect(tiltSteer(TILT_DEADZONE / 2 - 0.5, 0, 90)).toBe(0);
  });

  it('steers right when the right edge of the screen goes down, in every orientation', () => {
    // Portrait, lying flat: right edge down = positive gamma
    expect(tiltSteer(0, 15, 0)).toBeGreaterThan(0);
    // Landscape, top of the device to the left: screen's right edge is the device bottom
    expect(tiltSteer(15, 0, 90)).toBeGreaterThan(0);
    // Landscape the other way round: screen's right edge is the device top
    expect(tiltSteer(-15, 0, 270)).toBeGreaterThan(0);
    // Upside-down portrait
    expect(tiltSteer(0, -15, 180)).toBeGreaterThan(0);
  });

  it('is symmetric and saturates at full lock', () => {
    expect(tiltSteer(-15, 0, 90)).toBeCloseTo(-tiltSteer(15, 0, 90));
    expect(tiltSteer(TILT_FULL_LOCK, 0, 90)).toBeCloseTo(1);
    expect(tiltSteer(60, 0, 90)).toBe(1);
    expect(tiltSteer(-60, 0, 90)).toBe(-1);
  });

  it('reads the wheel angle, however far the device is leaned back', () => {
    // Landscape (top of the device to the left), screen leaned back towards the player,
    // then turned clockwise like a wheel. Device "up" vector: x = sin(pitch)cos(turn),
    // y = sin(pitch)sin(turn); converted to the Euler angles the browser would report.
    const rad = Math.PI / 180;
    const steerAt = (pitchDeg: number, turnDeg: number) => {
      const pitch = pitchDeg * rad;
      const turn = turnDeg * rad;
      const beta = Math.asin(Math.sin(pitch) * Math.sin(turn));
      const gamma = Math.asin(-(Math.sin(pitch) * Math.cos(turn)) / Math.cos(beta));
      return tiltSteer(beta / rad, gamma / rad, 90);
    };
    const expected = (10 - TILT_DEADZONE) / (TILT_FULL_LOCK - TILT_DEADZONE);
    for (const pitch of [35, 45, 70, 90]) {
      expect(steerAt(pitch, 0), `level at ${pitch}°`).toBeCloseTo(0);
      expect(steerAt(pitch, 10), `10° turn at ${pitch}°`).toBeCloseTo(expected);
      expect(steerAt(pitch, -10), `-10° turn at ${pitch}°`).toBeCloseTo(-expected);
    }
  });
});

describe('screen angle for tilt', () => {
  // Landscape, leaned back 45°: top of the device to the left gives up = +x (gamma < 0)
  it('follows gravity in landscape, whatever the browser reports', () => {
    // Regression: iPad Safari reported 0 in landscape, steering hard left all the time
    expect(resolveScreenAngle(0, -45, true, 0, 0)).toBe(90);
    expect(resolveScreenAngle(0, 45, true, 0, 0)).toBe(270);
    expect(resolveScreenAngle(0, -45, true, 270, 270)).toBe(90);
    expect(tiltSteer(0, -45, resolveScreenAngle(0, -45, true, 0, 0))).toBeCloseTo(0);
  });

  it('follows gravity in portrait', () => {
    expect(resolveScreenAngle(45, 0, false, 90, 90)).toBe(0);
    expect(resolveScreenAngle(-45, 0, false, 0, 0)).toBe(180);
  });

  it('falls back to the reported or previous angle when lying flat', () => {
    expect(resolveScreenAngle(0, 2, true, 270, 90)).toBe(270);
    expect(resolveScreenAngle(0, 2, true, 0, 90)).toBe(90);
    expect(resolveScreenAngle(0, 2, true, 0, 0)).toBe(90);
    expect(resolveScreenAngle(2, 0, false, 180, 0)).toBe(180);
  });

  it('keeps the orientation while steering at full lock', () => {
    for (const turn of [-30, 30]) {
      // Leaned back 45° in landscape (top left), turned like a wheel
      const rad = Math.PI / 180;
      const p = 45 * rad;
      const beta = Math.asin(Math.sin(p) * Math.sin(turn * rad));
      const gamma = Math.asin(-(Math.sin(p) * Math.cos(turn * rad)) / Math.cos(beta));
      expect(resolveScreenAngle(beta / rad, gamma / rad, true, 0, 0)).toBe(90);
    }
  });
});

describe('tilt debug readout', () => {
  it('shows raw sensor and screen values, with "-" for missing ones', () => {
    const lines = tiltDebugLines(
      {
        beta: 1.234,
        gamma: -45.67,
        orientationAngle: 0,
        windowOrientation: undefined,
        viewportWidth: 1180,
        viewportHeight: 820,
        usedAngle: 90,
        steer: -0.5,
      },
      true,
    );
    expect(lines).toEqual([
      'tilt on  steer -0.50',
      'beta 1.2  gamma -45.7',
      'screen 0  window -  used 90',
      'viewport 1180×820',
    ]);
  });

  it('says so when no sensor events have arrived', () => {
    expect(tiltDebugLines(undefined, false)).toEqual(['tilt off: no sensor data']);
  });
});

describe('mergeInputs', () => {
  it('ORs pedals and buttons and takes the first non-zero steer', () => {
    const merged = mergeInputs(
      { throttle: false, brake: false, steer: 0 },
      { throttle: true, brake: false, steer: -0.5, useItem: true },
      { throttle: false, brake: true, steer: 1 },
    );
    expect(merged).toEqual({ throttle: true, brake: true, steer: -0.5, useItem: true });
    expect(mergeInputs()).toEqual(NO_INPUT);
  });
});

describe('steering wheel picture', () => {
  it('turns with the steering, clockwise for right, clamped at full lock', () => {
    expect(wheelTurn(0)).toBe(0);
    expect(wheelTurn(1)).toBe(WHEEL_MAX_TURN);
    expect(wheelTurn(-1)).toBe(-WHEEL_MAX_TURN);
    expect(wheelTurn(0.5)).toBe(WHEEL_MAX_TURN / 2);
    expect(wheelTurn(3)).toBe(WHEEL_MAX_TURN);
  });
});
