/** In read mode, or in a proposal, what the chosen thing is, in a card on the map. The panel says the rest. */
import { distance } from '../../core/geo.js';
import { remove } from '../actions.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button } from '../kit.js';
import { letterOf } from '../letters.js';
import { map, mapBars, setMode, toMgrs } from '../rp.js';
import { reasonsOf, routeLengthM } from '../way_there.js';
import { whyList } from '../why.js';
import { distanceText } from '../units.js';
import { composition, sideName } from '../words.js';
import { groupLook, targetLook } from './look.js';

/** @param {import('../app.js').App} app @returns {{ draw: (scene: Object) => void }} */
export function createCard(app) {
  const element = el('section', { class: 'mg-card-map', hidden: true, 'aria-live': 'polite' });
  map().getContainer().parentElement.append(element);
  keepClear([element, ...mapBars()]);
  let shown = null;
  return {
    draw({ selected, reading, proposed, becomes, tables, nameOf }) {
      const thing = reading || proposed ? selected : null;      // the ruler and the pencil have a bar in its place
      element.hidden = !thing;
      const parts = thing && (proposed ? proposedContent(app.draft, thing, tables, { title: nameOf(thing), becomes })
        : content(app, thing, tables, nameOf(thing))), html = parts?.map(part => part.outerHTML).join();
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

function lookOf({ kind, view }, tables) {
  const look = el('span', { class: 'mg-card-look' });
  look.innerHTML = (kind === 'target' ? targetLook(view) : groupLook(view, tables)).html;       // our drawing: nothing of the file is in it
  return look;
}

/** What a thing of a proposal is, whose it is, and what becomes of it. Nothing there is to be changed: there is no button for it. */
function proposedContent({ session }, thing, tables, { title, becomes }) {
  const { kind, key, view } = thing, lines = becomes(key);
  const close = button({ label: t('kit.close'), icon: 'close', iconOnly: true, quiet: true,
    onClick: () => (thing.close ? thing.close() : session.selection.set(null)) });
  return [
    el('header', {}, lookOf(thing, tables), el('b', {}, title), close),
    kind === 'group' && el('p', {}, [sideName(view.side), composition(view)].join(', ')),
    el('p', {}, toMgrs(view)),
    ...lines.map(line => el('p', { class: 'mg-card-becomes' }, line)),
  ].filter(Boolean);
}

function content(app, thing, tables, title) {
  const { session } = app, { kind, id, view } = thing, look = lookOf(thing, tables);
  const route = kind === 'group' && view.route.length > 1
    && t('card.route', { distance: distanceText(routeLengthM(view, app.terrain)) });
  const close = button({ label: t('kit.close'), icon: 'close', iconOnly: true, quiet: true, onClick: () => session.selection.set(null) });
  return [
    el('header', {}, look, kind === 'group' && letterOf(app, view), el('b', {}, title), close),
    kind === 'group' && el('p', {}, composition(view)),
    el('p', {}, [toMgrs(view), route].filter(Boolean).join(', ')),
    view.meta?.why?.length > 0 && whyList(reasonsOf(session.store, view)),
    el('div', { class: 'mg-card-actions' }, button({ label: t('card.edit'), onClick: () => setMode('edit') }),
      button({ label: t('choose.delete'), onClick: () => remove(session, { kind, id }) })),
  ].filter(Boolean);
}
