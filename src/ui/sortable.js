/** A list whose lines go up and down under a finger or the mouse, held by their grip. Buttons do the same for the keyboard. */
import { el } from './dom.js';

const GRIP = '.mg-grip';

/** What holds a line. @param {string} title  what it is for */
export const grip = title => el('span', { class: 'mg-grip', 'aria-hidden': 'true', title }, '⠿');

/**
 * @param {HTMLElement} list
 * @param {(from: number, to: number) => void} onMove  hears of the end of a drag that changed the order
 * @returns {HTMLElement} the list
 */
export function sortable(list, onMove) {
  list.addEventListener('pointerdown', event => {
    const held = event.target.closest(GRIP), rows = [...list.children], row = held?.closest('li');
    if (!row || event.button !== 0) return;
    event.preventDefault();
    const from = rows.indexOf(row), startY = event.clientY, middles = rows.map(other => {
      const { top, height } = other.getBoundingClientRect();
      return top + height / 2;
    });
    let to = from;
    held.setPointerCapture(event.pointerId);
    row.classList.add('mg-held');
    const follow = ({ clientY }) => {
      const middle = middles[from] + clientY - startY;
      row.style.transform = `translateY(${clientY - startY}px)`;
      to = middles.filter((other, i) => i !== from && other < middle).length;
      rows.forEach((other, i) => other.classList.toggle('mg-makes-room', i === to && i !== from));
    };
    const end = ({ type }) => {
      held.removeEventListener('pointermove', follow);
      row.classList.remove('mg-held');
      row.style.transform = '';
      rows.forEach(other => other.classList.remove('mg-makes-room'));
      if (type === 'pointerup' && to !== from) onMove(from, to);
    };
    held.addEventListener('pointermove', follow);
    for (const type of ['pointerup', 'pointercancel']) held.addEventListener(type, end, { once: true });
  });
  return list;
}
