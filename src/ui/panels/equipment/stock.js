/** What an airfield or a pad gives to those who come during the game: whether they can take an aircraft there, with what, and how many. */
import { el } from '../../dom.js';
import { t } from '../../i18n.js';
import { note, section, tick } from '../../kit.js';
import { act } from '../run.js';
import { amountsSection } from './stock_amounts.js';

const SETTINGS = ['dynamicSpawn', 'hotStart', 'unlimited'];

/** The stock of `{ airbaseId }` or `{ padId }`, or null when it has none. Asked without a setting, the operation only answers. */
function stockOf({ store }, place) {
  const answer = store.run('set_airbase', place);
  return answer.ok ? answer.stock : null;
}

/** @param {import('../../app.js').App} app @param {{ airbaseId?: number, padId?: number }} place @returns {Node[]} */
export function stockFields(app, place) {
  const stock = stockOf(app, place);
  if (!stock) return [note(t('stock.none'))];
  return [...SETTINGS.map(name => tick({ label: t(`stock.${name}`), name: `stock.${name}`, value: stock[name],
    // a box that was refused goes back to what it was
    onChange: on => act(app, 'set_airbase', { ...place, [name]: on }, 'op.stock') || app.show(app.panel) })),
  el('div', { class: 'mg-stocks' }, amountsSection(app, place, stock.amounts))];
}

/** The section of a pad of the user; nothing for a building that is none. */
export function padSection(app, { units }) {
  const pad = units.find(({ kind }) => kind === 'Heliports'), stock = pad && stockOf(app, { padId: pad.id });
  if (!stock) return null;
  return section({ id: 'group.stock', title: t('stock.title'), open: false,
    summary: [stock.dynamicSpawn && t('stock.dynamicSpawn.short'), !stock.unlimited && t('stock.counted')].filter(Boolean).join(', ')
      || t('orders.usual'), body: () => stockFields(app, { padId: pad.id }) });
}
