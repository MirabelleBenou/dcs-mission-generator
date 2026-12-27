/** A few words next to the finger, while something is dragged where it cannot go. */
import { el } from '../dom.js';
import { map } from '../rp.js';

/** @returns {(spot: { x: number, y: number } | null, text?: string) => void}  a place in pixels of the map and the words, or null */
export function createHint() {
  const element = el('div', { class: 'mg-hint', hidden: true, 'aria-hidden': 'true' });
  map().getContainer().append(element);
  return (spot, text) => {
    element.hidden = !spot;
    if (!spot) return;
    element.textContent = text;
    element.style.transform = `translate(${spot.x}px, ${spot.y}px)`;
  };
}
