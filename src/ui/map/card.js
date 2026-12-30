/** In read mode, what the chosen thing is, in a card on the map. The panel says the rest. */
import { distance } from '../../core/geo.js';
import { remove } from '../actions.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button } from '../kit.js';
import { letterOf } from '../letters.js';
import { map, mapBars, setMode, toMgrs } from '../rp.js';
import { reasonsNow, whyList } from '../why.js';
import { distanceText } from '../units.js';
import { composition } from '../words.js';
import { groupLook, targetLook } from './look.js';

/** @param {import('../app.js').App} app @returns {{ draw: (scene: Object) => void }} */
export function createCard(app) {
  const element = el('section', { class: 'mg-card-map', hidden: true, 'aria-live': 'polite' });
  map().getContainer().parentElement.append(element);
  keepClear([element, ...mapBars()]);
  let shown = null;
  return {
    draw({ selected, reading, tables, nameOf }) {
      const thing = reading ? selected : null;      // the ruler and the pencil have a bar in its place
      element.hidden = !thing;
      const parts = thing && content(app, thing, tables, nameOf(thing)), html = parts?.map(part => part.outerHTML).join();
      if (thing && (shown?.thing !== thing || shown.html !== html)) {
        shown = { thing, html };
        element.replaceChildren(...parts);
      }
    },
  };
}

/**
 * What stands at the bottom of the map: the card, or the bar of the ruler or of the pencil. A message goes above it, and so do the credits
 * when it reaches their corner.
 */
function keepClear(elements) {
  const frame = map().getContainer(), corner = frame.querySelector('.leaflet-bottom.leaflet-right');
  const keep = (name, boxes) => {
    const height = boxes.length ? frame.getBoundingClientRect().bottom - Math.min(...boxes.map(({ top }) => top)) : 0;
    document.documentElement.style.setProperty(name, `${Math.round(height)}px`);
  };
  const sizes = new ResizeObserver(() => {
    const boxes = elements.filter(element => element.offsetHeight).map(element => element.getBoundingClientRect());
    keep('--mg-card-height', boxes);
    keep('--mg-corner-height', boxes.filter(({ right }) => right > corner.getBoundingClientRect().left));
  });
  [...elements, frame].forEach(element => sizes.observe(element));
}

function content(app, { kind, id, view }, tables, title) {
  const { session } = app;
  const look = el('span', { class: 'mg-card-look' });
  look.innerHTML = (kind === 'target' ? targetLook(view) : groupLook(view, tables)).html;       // our drawing: nothing of the file is in it
  const route = kind === 'group' && view.route.length > 1 && t('card.route', { distance: distanceText(lengthM(view)) });
  const close = button({ label: t('kit.close'), icon: 'close', iconOnly: true, quiet: true, onClick: () => session.selection.set(null) });
  return [
    el('header', {}, look, kind === 'group' && letterOf(app, view), el('b', {}, title), close),
    kind === 'group' && el('p', {}, composition(view)),
    el('p', {}, [toMgrs(view), route].filter(Boolean).join(', ')),
    view.meta?.why?.length > 0 && whyList(reasonsNow(session.store, view, view.meta.why)),
    el('div', { class: 'mg-card-actions' }, button({ label: t('card.edit'), onClick: () => setMode('edit') }),
      button({ label: t('choose.delete'), onClick: () => remove(session, { kind, id }) })),
  ].filter(Boolean);
}

/** As the crow flies from point to point; the panel gives the length on the roads. */
const lengthM = ({ route }) => route.slice(1).reduce((sum, point, i) => sum + distance(route[i], point), 0);
