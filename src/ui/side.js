/** The side of a thing, by its colour, its shape and its name: a square for blue, a diamond for red. */
import { el } from './dom.js';
import { sideName } from './words.js';

export const sideMark = side => el('span', { class: 'mg-side', 'data-side': side, title: sideName(side), role: 'img',
  'aria-label': sideName(side) });

/** A side as a choice: its shape, then its name. */
export const sideLabel = side => el('span', {}, sideMark(side), ` ${sideName(side)}`);
