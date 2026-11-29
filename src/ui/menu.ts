import { Tilt } from '../input/tilt';
import { drawTrackPreview } from '../render/minimap';
import type { Help } from './help';
import type { Track } from '../sim/track';
import type { Surface } from '../tracks/tracks';
import { stepSetting, type Settings, type SettingsLimits, type StepSetting } from './settings';

/** Settings only the host of a multiplayer race can change. */
const HOST_ONLY: readonly StepSetting[] = ['track', 'laps', 'aiCars', 'difficulty'];

export interface MenuOptions {
  trackNames: readonly string[];
  /** Label of each car in the picker. */
  carLabels: readonly string[];
  /** Name and one-line description of each car type, by id. */
  carClasses: Readonly<Record<string, { name: string; blurb: string }>>;
  /** Draws the picked car into the preview canvas. */
  drawCar: (canvas: HTMLCanvasElement, index: number) => void;
  maxAiCars: number;
  /** The track behind each menu index, for the miniature map. */
  trackPreview: (index: number) => { track: Track; surface: Surface };
  tilt: Tilt;
  /** Keys and items overlay, opened with the (?) next to the title. */
  help: Help;
  /** True once the on-screen controls are in use (may change after the menu is built). */
  isTouch: () => boolean;
  /** Called on every change, e.g. to store the settings. */
  onChange: (s: Settings) => void;
  onStart: (s: Settings) => void;
  /** Called from the sound buttons' click handler (a user gesture, which audio needs). */
  onSoundTap?: () => void;
}

/**
 * Start overlay shown before a race: steering choice with a live tilt preview (so players can
 * get a feel for it before the countdown), track, car, laps and number of AI cars.
 * The DOM lives in index.html (#menu); this class wires it up.
 */
export class Menu {
  private settings: Settings;
  private limits: SettingsLimits;
  /** A guest in someone else's race: the host decides track, laps and AI. */
  private guest = false;
  private readonly wheel: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly steeringRow: HTMLElement;
  private readonly preview: HTMLCanvasElement;
  private readonly carPreview: HTMLCanvasElement;
  /** Car and pixel ratio the car preview was last drawn for. */
  private carKey = '';
  /** Track index and size the preview was last drawn for, so it is only redrawn on change. */
  private previewKey = '';
  private tiltNote = '';

  constructor(
    private readonly root: HTMLElement,
    initial: Settings,
    private readonly opts: MenuOptions,
  ) {
    this.settings = initial;
    this.limits = { tracks: opts.trackNames.length, cars: opts.carLabels.length, maxAiCars: opts.maxAiCars };
    this.wheel = root.querySelector<HTMLElement>('#wheel')!;
    this.hint = root.querySelector<HTMLElement>('#steer-hint')!;
    this.steeringRow = root.querySelector<HTMLElement>('[data-row="steering"]')!;
    this.preview = root.querySelector<HTMLCanvasElement>('#track-preview')!;
    this.carPreview = root.querySelector<HTMLCanvasElement>('#car-preview')!;

    root.querySelector('#help-open')!.addEventListener('click', () => opts.help.open());

    for (const stepper of root.querySelectorAll<HTMLElement>('[data-setting]')) {
      const key = stepper.dataset.setting as StepSetting;
      for (const button of stepper.querySelectorAll<HTMLButtonElement>('[data-delta]')) {
        button.addEventListener('click', () => {
          this.change(stepSetting(this.settings, key, Number(button.dataset.delta), this.limits));
        });
      }
    }
    for (const button of root.querySelectorAll<HTMLButtonElement>('[data-steering]')) {
      button.addEventListener('click', () => void this.chooseSteering(button.dataset.steering === 'tilt'));
    }
    for (const button of root.querySelectorAll<HTMLButtonElement>('[data-sound]')) {
      button.addEventListener('click', () => {
        this.change({ ...this.settings, sound: button.dataset.sound === 'on' });
        this.opts.onSoundTap?.(); // a tap, so the audio can start right away
      });
    }
    if (!Tilt.supported) {
      root.querySelector<HTMLButtonElement>('[data-steering="tilt"]')!.disabled = true;
      this.tiltNote = window.isSecureContext ? 'No tilt sensor on this device' : 'Tilt needs HTTPS';
    }
    root.querySelector<HTMLButtonElement>('#start')!.addEventListener('click', () => void this.start());

    // Android grants the sensor without asking; iOS needs a tap (handled by the buttons)
    if (initial.steering === 'tilt' && Tilt.supported) void opts.tilt.enable();
    this.render();
  }

  /** Replaces the shown settings without calling `onChange` (e.g. the host's choices on a guest). */
  setSettings(s: Settings): void {
    this.settings = s;
    this.render();
  }

  /** A line under the title (e.g. why a multiplayer race ended); gone with the next change. */
  notice(text: string): void {
    const el = this.root.querySelector<HTMLElement>('#menu-notice')!;
    el.textContent = text;
    el.hidden = !text;
  }

  /** Fewer AI cars fit when more humans join. */
  setMaxAiCars(n: number): void {
    this.limits = { ...this.limits, maxAiCars: n };
  }

  /** As a guest the host-only settings are read-only and the host starts the race. */
  setGuest(guest: boolean): void {
    this.guest = guest;
    for (const key of HOST_ONLY) {
      for (const b of this.root.querySelectorAll<HTMLButtonElement>(`[data-setting="${key}"] button`)) b.disabled = guest;
    }
    const start = this.root.querySelector<HTMLButtonElement>('#start')!;
    start.disabled = guest;
    start.textContent = guest ? 'Waiting for the host…' : 'Start race';
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(): void {
    this.root.hidden = false;
    this.render();
  }

  close(): void {
    this.root.hidden = true;
    this.opts.help.close(); // e.g. a guest reading it when the host starts the race
  }

  /** Call every frame while open: moves the preview wheel with the tilt. */
  update(): void {
    if (!this.isOpen) return;
    const touch = this.opts.isTouch();
    this.steeringRow.hidden = !touch;
    const tilt = this.opts.tilt;
    this.wheel.style.transform = `rotate(${tilt.read() * 90}deg)`;
    this.wheel.classList.toggle('live', tilt.enabled);
    // Checked every frame: the canvas size changes with rotation and the compact layout
    const key = `${this.settings.track}:${this.preview.clientWidth}x${this.preview.clientHeight}:${window.devicePixelRatio}`;
    if (key !== this.previewKey) {
      this.previewKey = key;
      const { track, surface } = this.opts.trackPreview(this.settings.track);
      drawTrackPreview(this.preview, track, surface);
    }
    const carKey = `${this.settings.car}:${window.devicePixelRatio}`;
    if (carKey !== this.carKey) {
      this.carKey = carKey;
      this.opts.drawCar(this.carPreview, this.settings.car);
    }
  }

  /** Starts with the current settings; must run in a tap/click/key handler (tilt permission). */
  async start(): Promise<void> {
    if (this.guest) return;
    if (this.settings.steering === 'tilt' && !this.opts.tilt.enabled) await this.enableTilt();
    (document.activeElement as HTMLElement | null)?.blur(); // so Enter/Space can't re-press a menu button
    this.opts.onStart(this.settings);
  }

  private async chooseSteering(tilt: boolean): Promise<void> {
    if (!tilt) {
      this.opts.tilt.enabled = false;
      this.change({ ...this.settings, steering: 'buttons' });
      return;
    }
    this.change({ ...this.settings, steering: 'tilt' });
    await this.enableTilt();
  }

  private async enableTilt(): Promise<void> {
    if (await this.opts.tilt.enable()) return this.render();
    this.tiltNote = 'Tilt permission was refused';
    this.change({ ...this.settings, steering: 'buttons' });
  }

  private change(s: Settings): void {
    this.notice('');
    this.settings = s;
    this.opts.onChange(s);
    this.render();
  }

  private render(): void {
    const s = this.settings;
    const out = (key: string) => this.root.querySelector<HTMLOutputElement>(`[data-setting="${key}"] output`)!;
    out('track').textContent = this.opts.trackNames[s.track] ?? '?';
    this.carPreview.ariaLabel = this.opts.carLabels[s.car] ?? '?'; // shown as a picture, named for screen readers
    const cls = this.opts.carClasses[s.carClass];
    out('carClass').textContent = cls?.name ?? '?';
    this.root.querySelector<HTMLElement>('#class-hint')!.textContent = cls?.blurb ?? '';
    out('laps').textContent = String(s.laps);
    out('aiCars').textContent = String(s.aiCars);
    out('difficulty').textContent = s.difficulty[0]!.toUpperCase() + s.difficulty.slice(1);
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('[data-steering]')) {
      button.classList.toggle('on', button.dataset.steering === s.steering);
    }
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('[data-sound]')) {
      button.classList.toggle('on', (button.dataset.sound === 'on') === s.sound);
    }
    const tiltOn = s.steering === 'tilt' && this.opts.tilt.enabled;
    this.hint.textContent =
      s.steering === 'tilt'
        ? tiltOn
          ? 'Hold it like a steering wheel – try it here'
          : 'Tap Tilt to turn on the sensor'
        : this.tiltNote || 'Left/right buttons steer';
    this.update();
  }
}
