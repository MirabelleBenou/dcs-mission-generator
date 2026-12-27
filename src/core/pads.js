/** The pads of helicopters: statics that a flight starts from, or comes down on. */
import { get, list } from './lua.js';
import { findUnit } from './edit.js';
import { Refusal } from './refusal.js';

/**
 * The unit of a pad that such a flight can use. A ship is not one here: it moves, and its points with it.
 * @param {{ category: string, side: string }} flight
 * @returns {object} the table of the unit. Refused: NOT_FOUND, and WRONG_PAD, where `why` says what is wrong
 */
export function requirePad(state, padId, { category, side }) {
  const pad = findUnit(state, padId),
    unit = list(get(pad.table, 'units')).find((one) => get(one, 'unitId') === padId);
  const wrong = (why, more) => new Refusal('WRONG_PAD', { padId, why, ...more });
  if (category !== 'helicopter') throw wrong('plane');
  if (get(unit, 'category') !== 'Heliports') throw wrong('notAPad', { type: get(unit, 'type') });
  if (pad.side !== side) throw wrong('side', { side: pad.side });
  return unit;
}

/** The fields of a point that tie it to a pad. */
export const onPad = (padId) => ({ helipadId: padId, linkUnit: padId });
