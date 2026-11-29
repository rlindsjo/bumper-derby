import { ITEM_LOOKS } from '../render/items';
import { ITEM_GUIDE, ITEM_RULES, KEY_GUIDE, TOUCH_GUIDE, type ControlEntry } from './help-guide';

/**
 * The help overlay opened by the (?) button in the menu: controls and what each item does.
 * The DOM lives in index.html (#help); this class fills it and opens/closes it.
 */
export class Help {
  constructor(private readonly root: HTMLElement) {
    fillControls(root.querySelector('#help-keys')!, KEY_GUIDE);
    fillControls(root.querySelector('#help-touch')!, TOUCH_GUIDE);
    fillItems(root.querySelector('#help-rules')!, root.querySelector('#help-items')!);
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
    this.root.querySelector<HTMLElement>('.panel')!.scrollTop = 0;
    this.root.querySelector<HTMLElement>('#help-close')!.focus();
  }

  close(): void {
    this.root.hidden = true;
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

function fillItems(rules: HTMLElement, list: HTMLElement): void {
  for (const rule of ITEM_RULES) {
    const li = document.createElement('li');
    li.textContent = rule;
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
