/** The frame that is drawn on the ground to take several groups: it says how many it holds before it is let go. */
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { map } from '../rp.js';

/**
 * @param {(corners: { left: number, top: number, right: number, bottom: number }) => number[]} inside  the ids of the groups in a frame, in
 *   pixels of the map
 * @returns {(from: { x: number, y: number }, onTake: (ids: number[]) => void) => import('./hands.js').Drag}
 */
export function createFrame(inside) {
  const count = el('b', {}), element = el('div', { class: 'mg-frame', hidden: true, 'aria-hidden': 'true' }, count);
  map().getContainer().append(element);
  return (from, onTake) => {
    let ids = [];
    return {
      move(_, spot) {
        const [left, right] = [from.x, spot.x].sort((a, b) => a - b), [top, bottom] = [from.y, spot.y].sort((a, b) => a - b);
        Object.assign(element.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` });
        ids = inside({ left, top, right, bottom });
        count.textContent = t('several.count', { n: ids.length });
        element.hidden = false;
      },
      end() {
        element.hidden = true;
        onTake(ids);
      },
      cancel() { element.hidden = true; },
    };
  };
}
