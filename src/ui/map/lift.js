/** The editing bar says more once something is chosen, and grows: what is in hand must not end under it. */
import { map, underBarPx } from '../rp.js';

const MARGIN_PX = 12;
const TOP_PX = 64;               // the modes stand there

/**
 * Moves the map up, just enough for what was chosen to stand above the bar, with its line, its name and its handle. What is out of sight,
 * or too large for the room that is left, keeps its symbol where it can be seen.
 * @param {Object} scene  what is drawn: see map.js
 */
export function liftAboveBar({ selected, selection }) {
  if (!selected) return;
  const frame = map().getContainer(), { top, bottom } = frame.getBoundingClientRect(), { id } = selected;
  const boxesOf = grips => grips.flatMap(grip => [...frame.querySelectorAll(`[data-grip="${grip}"]`)])
    .map(element => (element.matches('.mg-tag') ? element.firstElementChild : element).getBoundingClientRect());
  const [main, ...others] = selection.point ? boxesOf([`point ${selection.point}`])
    : boxesOf([`${selection.kind} ${selection.id}`, selected.key, `whole ${id}`, `site ${id}`, 'heading']);
  if (!main || main.bottom < top || main.top > bottom) return;
  const lowest = Math.max(...[main, ...others].map(box => box.bottom)) + MARGIN_PX - (bottom - underBarPx());
  const by = Math.min(lowest, main.top - top - TOP_PX);
  if (by > 0) map().panBy([0, by], { animate: false });
}
