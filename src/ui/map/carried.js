/**
 * Several groups while a hand moves or turns them. Their symbols go along as a picture, and the operation is run once, when they are put
 * down: with a hundred groups, it takes longer than the time between two images.
 */
import { el } from '../dom.js';
import { map } from '../rp.js';
import { groupLook } from './look.js';
import { where } from './where.js';

const MOST = 300;

/**
 * @param {import('../../core/views.js').GroupView[]} groups
 * @param {Object} tables
 * @param {{ x: number, y: number }} middle  in pixels of the map
 */
export function carry(groups, tables, middle) {
  const element = el('div', { class: 'mg-carried', 'aria-hidden': 'true' });
  element.style.transformOrigin = `${middle.x}px ${middle.y}px`;
  element.append(...groups.slice(0, MOST).map(group => {
    const { x, y } = map().latLngToContainerPoint(where(group).at), mark = el('span', { style: `left: ${x}px; top: ${y}px` });
    mark.innerHTML = groupLook(group, tables).html;                                          // our drawing: nothing of the file is in it
    return mark;
  }));
  map().getContainer().append(element);
  document.body.classList.add('mg-carrying');
  return {
    shift: ({ right, down }) => { element.style.transform = `translate(${right}px, ${down}px)`; },
    turn(deg) {
      element.style.transform = `rotate(${deg}deg)`;
      element.style.setProperty('--back', `${-deg}deg`);                                       // the symbols stay upright
    },
    putDown() {
      element.remove();
      document.body.classList.remove('mg-carrying');
    },
  };
}
