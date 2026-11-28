import type { DriverInput } from '../sim/types';

export interface KeyMap {
  throttle: string;
  brake: string;
  left: string;
  right: string;
  /** Uses the held item. */
  useItem: string;
}

/** Uses KeyboardEvent.code, so WASD works regardless of keyboard layout. */
export const ARROWS: KeyMap = { throttle: 'ArrowUp', brake: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', useItem: 'Space' };
export const WASD: KeyMap = { throttle: 'KeyW', brake: 'KeyS', left: 'KeyA', right: 'KeyD', useItem: 'Space' };

export class Keyboard {
  private readonly down = new Set<string>();

  constructor(target: Window = window) {
    target.addEventListener('keydown', (e) => {
      this.down.add(e.code);
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    });
    target.addEventListener('keyup', (e) => this.down.delete(e.code));
    // Avoid stuck keys when the tab loses focus
    target.addEventListener('blur', () => this.down.clear());
  }

  isDown(code: string): boolean {
    return this.down.has(code);
  }

  read(map: KeyMap): DriverInput {
    const left = this.isDown(map.left);
    const right = this.isDown(map.right);
    return {
      throttle: this.isDown(map.throttle),
      brake: this.isDown(map.brake),
      steer: left === right ? 0 : left ? -1 : 1,
      useItem: this.isDown(map.useItem),
    };
  }
}
