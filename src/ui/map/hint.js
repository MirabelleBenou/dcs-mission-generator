/** A few words next to the hand, while something is dragged: how far it went, or why it cannot go there. */
import { el } from '../dom.js';
import { map } from '../rp.js';

const BESIDE_PX = 18, ABOVE_PX = 22, OVER_FINGER_PX = 56, EDGE_PX = 8;

/**
 * @typedef {(spot: { x: number, y: number, finger?: boolean } | null, text?: string | null, refused?: boolean) => void} Hint
 *   `spot`: in pixels of the container, and whether a finger is there: the words stand above it, a mouse has them beside its arrow
 * @param {HTMLElement} [container]  where the hand is: the map, or the view in 3D
 * @returns {Hint}  to call with null once the hand is gone
 */
export function createHint(container = map().getContainer()) {
  const element = el('div', { class: 'mg-hint', hidden: true, 'aria-hidden': 'true' });
  container.append(element);
  return (spot, text, refused = false) => {
    element.hidden = !spot || !text;
    if (element.hidden) return;
    element.textContent = text;
    element.classList.toggle('mg-no', refused);
    const { offsetWidth: width, offsetHeight: height } = element, gap = spot.finger ? OVER_FINGER_PX : ABOVE_PX;
    const left = spot.x + (spot.finger ? -width / 2 : BESIDE_PX), above = spot.y - gap - height;
    const inside = Math.max(EDGE_PX, Math.min(left, container.clientWidth - width - EDGE_PX));
    element.style.transform = `translate(${Math.round(inside)}px, ${Math.round(above < EDGE_PX ? spot.y + gap : above)}px)`;
  };
}
