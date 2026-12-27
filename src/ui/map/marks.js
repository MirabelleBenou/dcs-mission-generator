/**
 * Marks on the map: what a finger can take hold of, or read. Each has a key; from one drawing to the next, only the marks that changed are
 * touched, so an element that holds the focus or a finger stays.
 */
import { leaflet, overlay } from '../rp.js';

/**
 * @typedef {Object} Mark
 * @property {Object} at          Leaflet position
 * @property {string} html
 * @property {number} size        side of the square that a finger can touch, in pixels
 * @property {string} [look]      classes to add
 * @property {number} [turnDeg]   turns the inside of the mark (`--turn`)
 * @property {string} [grip]      what this mark takes hold of: see hands.js
 * @property {string} [title]     tooltip and accessible name
 * @property {boolean} [focusable]  can be reached with Tab
 * @property {number} [front]     the highest is drawn above the others
 */

/**
 * @param {string} name
 * @param {number} zIndex
 * @param {string} className  of every mark
 */
export function markLayer(name, zIndex, className) {
  const lib = leaflet(), layer = overlay(name, zIndex), { pane } = layer.options, marks = new Map();

  const put = (key, mark) => {
    const icon = iconOf(lib, className, mark);
    const marker = lib.marker(mark.at, { pane, icon, interactive: false, keyboard: false, zIndexOffset: mark.front ?? 0 }).addTo(layer);
    marks.set(key, { marker, mark });
    dress(marker.getElement(), null, mark);
  };
  const change = (known, mark) => {
    const { marker, mark: old } = known;
    if (mark.at !== old.at) marker.setLatLng(mark.at);
    const another = mark.html !== old.html || mark.size !== old.size;
    if (another) marker.setIcon(iconOf(lib, className, mark));
    if (mark.front !== old.front) marker.setZIndexOffset(mark.front ?? 0);
    dress(marker.getElement(), another ? null : old, mark);              // Leaflet takes our classes away with the old drawing
    known.mark = mark;
  };

  return {
    /** Draws these marks, and takes the others away. @param {Map<string, Mark>} wanted */
    draw(wanted) {
      for (const [key, { marker }] of marks) {
        if (wanted.has(key)) continue;
        layer.removeLayer(marker);
        marks.delete(key);
      }
      for (const [key, mark] of wanted) {
        const known = marks.get(key);
        if (known) change(known, mark);
        else put(key, mark);
      }
    },
  };
}

const iconOf = (lib, className, { html, size }) => lib.divIcon({ className, html, iconSize: [size, size] });

function dress(element, old, mark) {
  const { look = '', turnDeg = 0, grip, title, focusable } = mark;
  if (old?.look !== mark.look) {
    element.classList.remove(...words(old?.look));
    element.classList.add(...words(look));
  }
  if (old?.turnDeg !== mark.turnDeg) element.style.setProperty('--turn', `${turnDeg}deg`);
  attribute(element, 'data-grip', grip);
  attribute(element, 'title', title);
  attribute(element, 'aria-label', title);
  attribute(element, 'role', focusable ? 'button' : null);
  attribute(element, 'tabindex', focusable ? '0' : null);
}

const words = (text = '') => text.split(' ').filter(Boolean);

function attribute(element, name, value) {
  if (value === undefined || value === null) element.removeAttribute(name);
  else if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}
