import { PAINT } from '../render/cars';
import { ITEM_LOOKS, drawItemBox } from '../render/items';
import { BOX_MARK, CAR_TYPE_GUIDE, DRIVER_GUIDE, ITEM_GUIDE, ITEM_RULES, KEY_GUIDE, TOUCH_GUIDE, type ControlEntry } from './help-guide';

/**
 * The help overlay opened by the (?) button in the menu: controls, the car types, what each item does and
 * who the computer drivers are. The DOM lives in index.html (#help); this class fills it and
 * opens/closes it. `drawCar` paints a car sprite into a canvas (needs the vehicle atlas).
 */
export class Help {
  private readonly carCanvases: { canvas: HTMLCanvasElement; sprite: string }[] = [];
  private carsDrawn = false;

  constructor(
    private readonly root: HTMLElement,
    private readonly drawCar: (canvas: HTMLCanvasElement, sprite: string) => void,
  ) {
    fillControls(root.querySelector('#help-keys')!, KEY_GUIDE);
    fillControls(root.querySelector('#help-touch')!, TOUCH_GUIDE);
    fillCarTypes(root.querySelector('#help-cars')!);
    fillItems(root.querySelector('#help-rules')!, root.querySelector('#help-items')!);
    this.fillDrivers(root.querySelector('#help-drivers')!);
    root.querySelector('#help-close')!.addEventListener('click', () => this.close());
    // A tap on the dimmed backdrop (outside the panel) closes too
    root.addEventListener('click', (e) => {
      if (e.target === root) this.close();
    });
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(): void {
    this.root.hidden = false;
    // Canvases have no size while the overlay is hidden, so the cars are drawn on first open
    if (!this.carsDrawn) {
      for (const { canvas, sprite } of this.carCanvases) this.drawCar(canvas, sprite);
      this.carsDrawn = true;
    }
    this.root.querySelector<HTMLElement>('.panel')!.scrollTop = 0;
    this.root.querySelector<HTMLElement>('#help-close')!.focus();
  }

  close(): void {
    this.root.hidden = true;
  }

  private fillDrivers(list: HTMLElement): void {
    for (const entry of DRIVER_GUIDE) {
      const li = document.createElement('li');
      li.className = 'driver';
      li.style.setProperty('--paint', PAINT[entry.colour]);

      const car = document.createElement('canvas');
      car.setAttribute('aria-hidden', 'true');
      this.carCanvases.push({ canvas: car, sprite: entry.sprite });

      const name = document.createElement('h3');
      name.textContent = entry.name;
      const bio = document.createElement('p');
      bio.textContent = entry.bio;

      li.append(car, name, bio);
      list.append(li);
    }
  }
}

function fillControls(table: HTMLElement, entries: readonly ControlEntry[]): void {
  for (const entry of entries) {
    const row = document.createElement('tr');
    const keys = document.createElement('th');
    keys.textContent = entry.keys;
    const action = document.createElement('td');
    action.textContent = entry.action;
    row.append(keys, action);
    table.append(row);
  }
}

function fillCarTypes(list: HTMLElement): void {
  for (const entry of CAR_TYPE_GUIDE) {
    const li = document.createElement('li');
    li.className = 'car-type';
    const name = document.createElement('h3');
    name.textContent = entry.name;
    const blurb = document.createElement('p');
    blurb.className = 'type';
    blurb.textContent = entry.blurb;
    const text = document.createElement('p');
    text.className = 'text';
    text.textContent = entry.text;
    const tip = document.createElement('p');
    tip.className = 'tip';
    tip.textContent = entry.tip;
    const drivers = document.createElement('p');
    drivers.className = 'raced-by';
    drivers.textContent = entry.drivers.join(', ');
    li.append(name, blurb, text, tip, drivers);
    list.append(li);
  }
}

/** A small item box as drawn on the track, to sit in a line of text. */
function itemBoxPicture(): HTMLCanvasElement {
  const size = 20; // CSS px
  const dpr = window.devicePixelRatio || 1;
  const canvas = document.createElement('canvas');
  canvas.className = 'item-box';
  canvas.setAttribute('role', 'img');
  canvas.ariaLabel = '?';
  canvas.width = canvas.height = Math.round(size * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(canvas.width / size, canvas.height / size);
  ctx.translate(size / 2, size / 2);
  // A bit under half the size: the outline is drawn half outside the box
  drawItemBox(ctx, (size / 2) * (14 / 16));
  return canvas;
}

function fillItems(rules: HTMLElement, list: HTMLElement): void {
  for (const rule of ITEM_RULES) {
    const li = document.createElement('li');
    rule.split(BOX_MARK).forEach((part, i) => {
      if (i > 0) li.append(itemBoxPicture());
      li.append(part);
    });
    rules.append(li);
  }
  for (const entry of ITEM_GUIDE) {
    const look = ITEM_LOOKS[entry.kind];
    const li = document.createElement('li');
    li.className = 'item';
    li.style.setProperty('--item-color', look.color);

    const icon = document.createElement('div');
    icon.className = 'icon';
    if (look.svg) icon.innerHTML = look.svg;
    else icon.textContent = look.icon;

    const name = document.createElement('h3');
    name.textContent = look.name;
    const type = document.createElement('p');
    type.className = 'type';
    type.textContent = entry.type;
    const text = document.createElement('p');
    text.className = 'text';
    text.textContent = entry.text;
    const tip = document.createElement('p');
    tip.className = 'tip';
    tip.textContent = entry.tip;

    li.append(icon, name, type, text, tip);
    list.append(li);
  }
}
