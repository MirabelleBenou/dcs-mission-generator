/** The mission that a draw is made on when none is open: of the map that is shown, at dawn of a usual day of the period. */
import { blankMission } from '../../core/blank.js';
import { loadTables } from '../../core/tables.js';
import { theatre } from '../rp.js';
import { dateFor } from './asked.js';

const DAWN_S = 5 * 3600 + 40 * 60;
const partsOf = date => Object.fromEntries(date.split('-').map((part, i) => [['Year', 'Month', 'Day'][i], Number(part)]));
let last = null;

<<<<<<< HEAD
/** @param {'coldWar' | 'modern'} period @param {string} [map]  that of the page when it is not said */
export function freshMission(period, map = theatre()) {
  const key = `${map} ${period}`;
  // a state never changes: the form asks for it each time that it is drawn
  if (last?.key !== key) last = { key, state: blankMission(loadTables(), { theatre: map, date: partsOf(USUAL_DATES[period]),
=======
/** @param {'coldWar' | 'modern'} period @param {string} [wanted]  the day that the order gives */
export function freshMission(period, wanted) {
  const date = dateFor(null, period, wanted), key = `${theatre()} ${period} ${date}`;
  // a state never changes: the form asks for it each time that it is drawn
  if (last?.key !== key) last = { key, state: blankMission(loadTables(), { theatre: theatre(), date: partsOf(date),
>>>>>>> origin/lot/v10-recette
    startS: DAWN_S, sides: period }) };
  return last.state;
}
