/** The editing bar says more once something is chosen, and grows: what is in hand must not end under it. */
import { map, underBarPx } from '../rp.js';

const MARGIN_PX = 12;
const TOP_PX = 64;               // the modes stand there

/**
 * Moves the map up, just enough for what was chosen to stand above the bar, with its line, its name and its handle. What is out of sight,
 * or too large for the room that is left, keeps its symbol where it can be seen.
 * @param {Object} scene  what is drawn: see map.js; of several groups, it is their disc that counts
 */
export function liftAboveBar({ selected, selection, many }) {
  if (!selected && !many.size) return;
  const frame = map().getContainer(), { top, bottom } = frame.getBoundingClientRect();
  const boxesOf = grips => grips.flatMap(grip => [...frame.querySelectorAll(`[data-grip="${grip}"]`)])
    .map(element => (element.matches('.mg-tag') ? element.firstElementChild : element).getBoundingClientRect());
  const [main, ...others] = boxesOf(many.size ? ['several', 'several-turn'] : gripsOf(selected, selection));
  if (!main || main.bottom < top || main.top > bottom) return;
  const lowest = Math.max(...[main, ...others].map(box => box.bottom)) + MARGIN_PX - (bottom - underBarPx());
  const by = Math.min(lowest, main.top - top - TOP_PX);
  if (by > 0) map().panBy([0, by], { animate: false });
}

/** The marks of what is in hand, the main one first. */
const gripsOf = ({ id, key }, { kind, id: chosen, point }) => (point ? [`point ${point}`]
  : [`${kind} ${chosen}`, key, `whole ${id}`, `site ${id}`, 'heading']);
