/** In read mode, what the chosen thing is, in a card on the map. The panel says the rest. */
import { distance } from '../../core/geo.js';
import { remove } from '../actions.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button } from '../kit.js';
import { typeName } from '../names.js';
import { map, setMode, toMgrs } from '../rp.js';
import { groupLook, targetLook } from './look.js';

/** @param {import('../app.js').App} app @returns {{ draw: (scene: Object) => void }} */
export function createCard(app) {
  const element = el('section', { class: 'mg-card-map', hidden: true, 'aria-live': 'polite' });
  map().getContainer().parentElement.append(element);
  let shown = null;
  return {
    draw({ selected, editing, tables, nameOf }) {
      const thing = editing ? null : selected;
      element.hidden = !thing;
      if (!thing || (shown?.thing === thing && shown.title === nameOf(thing))) return;
      shown = { thing, title: nameOf(thing) };
      element.replaceChildren(...content(app, thing, tables, shown.title));
    },
  };
}

function content({ session }, { kind, id, view }, tables, title) {
  const look = el('span', { class: 'mg-card-look' });
  look.innerHTML = (kind === 'target' ? targetLook(view) : groupLook(view, tables)).html;       // our drawing: nothing of the file is in it
  const km = kind === 'group' && view.route.length > 1 && t('card.route', { n: routeKm(view) });
  const close = button({ label: t('kit.close'), icon: 'cross', iconOnly: true, quiet: true, onClick: () => session.selection.set(null) });
  return [
    el('header', {}, look, el('b', {}, title), close),
    kind === 'group' && el('p', {}, madeOf(view, tables)),
    el('p', {}, [toMgrs(view), km].filter(Boolean).join(', ')),
    el('div', { class: 'mg-card-actions' }, button({ label: t('card.edit'), onClick: () => setMode('edit') }),
      button({ label: t('choose.delete'), onClick: () => remove(session, { kind, id }) })),
  ].filter(Boolean);
}

/** What a group is made of: 4 × T-72B, 2 × Ural-375. */
function madeOf({ category, units }, tables) {
  const counts = new Map();
  for (const { type } of units) counts.set(type, (counts.get(type) ?? 0) + 1);
  return [...counts].map(([type, count]) => `${count} × ${typeName(tables, category, type)}`).join(', ');
}

/** As the crow flies from point to point; the panel gives the length on the roads. */
const routeKm = ({ route }) => Math.round(route.slice(1).reduce((sum, point, i) => sum + distance(route[i], point), 0) / 1000);
