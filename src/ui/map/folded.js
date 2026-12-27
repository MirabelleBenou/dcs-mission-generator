/** The things that are folded under one symbol, in a short list next to it: a touch chooses one, which then stands out on the map. */
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button } from '../kit.js';
import { map } from '../rp.js';
import { composition } from '../words.js';
import { groupLook, targetLook } from './look.js';
import { where } from './where.js';

const MOST = 40;
const EDGE_PX = 8, BESIDE_PX = 28;

/** @returns {{ open: (things: import('./things.js').Thing[], options: Object) => void, close: () => void }} */
export function createFoldedList() {
  const element = el('div', { class: 'mg-folded-list', role: 'dialog', hidden: true });
  const frame = map().getContainer().parentElement;
  frame.append(element);
  const close = () => {
    if (element.hidden) return;
    const focused = element.contains(document.activeElement);
    element.hidden = true;
    element.replaceChildren();
    if (focused) map().getContainer().focus({ preventScroll: true });
  };
  document.addEventListener('pointerdown', event => !element.contains(event.target) && close(), true);
  element.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close();
  });
  map().on('movestart resize', close);

  return {
    close,
    /**
     * The first of these things is the one whose symbol was touched.
     * @param {import('./things.js').Thing[]} things
     * @param {{ tables: Object, nameOf: (thing: Object) => string, onChoose: (thing: Object) => void, onCloser: () => void }} options
     */
    open(things, { tables, nameOf, onChoose, onCloser }) {
      const title = t('map.choose', { n: things.length });
      const rows = things.slice(0, MOST).map(thing => row(thing, { tables, name: nameOf(thing), onClick: () => {
        close();
        onChoose(thing);
      } }));
      element.setAttribute('aria-label', title);
      element.replaceChildren(el('b', { class: 'mg-folded-title' }, title), el('div', { class: 'mg-folded-rows' }, ...rows),
        button({ label: things.length > MOST ? t('map.closer.more', { n: things.length - MOST }) : t('map.closer'), quiet: true,
          onClick: () => {
            close();
            onCloser();
          } }));
      element.hidden = false;
      const spot = map().latLngToContainerPoint(where(things[0].view).at);
      Object.assign(element.style, placeOf(spot, element, frame));
      rows[0].focus({ preventScroll: true });
    },
  };
}

function row({ kind, view }, { tables, name, onClick }) {
  const picture = el('span', { class: 'mg-item-picture' });
  // our drawing: nothing of the file is in it
  picture.innerHTML = (kind === 'target' ? targetLook(view) : groupLook(view, tables)).html;
  return el('button', { type: 'button', class: 'mg-item', onclick: onClick }, picture, el('span', { class: 'mg-item-text' },
    el('b', {}, name), el('small', {}, kind === 'target' ? t('list.onMap') : composition(view))));
}

/** On the right of the symbol, or on its left, or over it when there is no room; whole in the frame, above the editing bar. */
function placeOf({ x, y }, { offsetWidth: width, offsetHeight: height }, frame) {
  const bar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--mg-tools-height')) || 0;
  const right = x + BESIDE_PX, left = x - BESIDE_PX - width, room = frame.clientWidth - EDGE_PX;
  const beside = right + width <= room ? right : left >= EDGE_PX ? left : Math.max(EDGE_PX, Math.min(x - width / 2, room - width));
  const lowest = frame.clientHeight - bar - EDGE_PX - height;
  return { left: `${beside}px`, top: `${Math.max(EDGE_PX, Math.min(y - height / 2, lowest))}px` };
}
