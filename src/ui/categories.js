/**
 * The buttons of categories above a long list, in the manner of the weapons of the Flight Configurator of Mission Plan: one category at a
 * time, or all of them; a category with nothing in it is greyed. One component for every list of the page: those of `select` (kit.js, the
 * option `categories`), the weapons and the templates.
 */
import { el } from './dom.js';
import { t } from './i18n.js';

const chosen = new Map();                                 // the last choice made in each kind of list, as long as the page is open
const STEPS = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/**
 * The category that a list opens on: the last one chosen for this kind of list, then `start`, then all of them (''). One that this list
 * does not have, or that holds nothing, is passed over.
 * @param {string} key  the kind of list
 * @param {{ id: string, count: number }[]} categories
 */
export function firstCategory(key, categories, start = '') {
  const holds = id => id === '' || categories.some(one => one.id === id && one.count > 0);
  return [chosen.get(key), start].find(id => id !== undefined && holds(id)) ?? '';
}

/**
 * @param {{ key: string, name: string, categories: { id: string, label: string, count: number }[], value: string,
 *   onChange: (id: string) => void, label?: string, all?: string }} options  `name`: of the buttons, `name.id` and `name.all`; `value`:
 *   the category that holds, '' for all of them
 */
export function categoryBar({ key, name, categories, value, onChange, label = t('cats.label'), all = t('cats.all') }) {
  const buttons = [{ id: '', label: all }, ...categories].map(({ id, label: text, count }) => el('button', { type: 'button',
    class: 'tbm-cat', name: `${name}.${id || 'all'}`, 'data-category': id, disabled: count === 0,
    // the keyboard of a screen stays up, in the search beside
    onpointerdown: event => event.preventDefault(), onmousedown: event => event.preventDefault(), onclick: () => choose(id) },
  text, count !== undefined && el('span', { class: 'c' }, ` ${count}`)));
  const mark = () => buttons.forEach(one => {
    const holds = one.dataset.category === value;
    one.setAttribute('aria-pressed', String(holds));
    one.tabIndex = holds ? 0 : -1;
  });
  const choose = id => {
    value = id;
    chosen.set(key, id);
    mark();
    onChange(id);
  };
  const byKey = event => {
    const step = STEPS[event.key], open = buttons.filter(one => !one.disabled), at = open.indexOf(event.target);
    if (!step || at < 0) return;
    event.preventDefault();
    const next = open[(at + step + open.length) % open.length];
    next.focus();
    choose(next.dataset.category);
  };
  mark();
  return el('div', { class: 'tbm-cats mg-cats', role: 'group', 'aria-label': label, onkeydown: byKey }, ...buttons);
}
