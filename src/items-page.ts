import { ITEM_LOOKS } from './render/items';
import { ITEM_GUIDE, ITEM_RULES } from './ui/item-guide';

/** items.html: every item with its icon and what it does. */
const rules = document.getElementById('rules')!;
for (const rule of ITEM_RULES) {
  const li = document.createElement('li');
  li.textContent = rule;
  rules.append(li);
}

const list = document.getElementById('items')!;
for (const entry of ITEM_GUIDE) {
  const look = ITEM_LOOKS[entry.kind];
  const li = document.createElement('li');
  li.className = 'item';
  li.style.setProperty('--item-color', look.color);

  const icon = document.createElement('div');
  icon.className = 'icon';
  if (look.svg) icon.innerHTML = look.svg;
  else icon.textContent = look.icon;

  const name = document.createElement('h2');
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
