/** The letter of each flight, on the screen: see src/core/letters.js. */
import { lettersOf } from '../core/letters.js';
import { groups } from '../core/views.js';
import { el } from './dom.js';
import { sideOfPlayers } from './titles.js';

let last = {};

/** The letters of the mission that is open. @param {import('./app.js').App} app @returns {ReturnType<typeof lettersOf>} */
export function lettersIn(app) {
  const { state } = app.store, side = sideOfPlayers(app);
  if (last.state !== state || last.side !== side) last = { state, side, letters: lettersOf(groups(state), side) };
  return last.letters;
}

/** The letter of a flight, before its name; nothing for a group that does not fly. @param {import('./app.js').App} app */
export function letterOf(app, { id, side }) {
  const mark = lettersIn(app).get(id);
  return mark && el('span', { class: `mg-letter mg-${side}` }, mark.letter);
}
