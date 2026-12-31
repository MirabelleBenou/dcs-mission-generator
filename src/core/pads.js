/** What a flight starts from, or comes down on, that is no airfield: the pads, which are statics, and the decks of the ships. */
import { get, list } from './lua.js';
import { findUnit } from './edit.js';
import { neverStood } from './deck-places.js';
import { deckTakes } from './hulls.js';
import { Refusal } from './refusal.js';

/** How many helicopters a pad holds. Any other thing of the kind holds one. */
const ROOM = { FARP: 4 };

/** How many helicopters have a place of their own on such a pad. The decks of the ships: deck-places.js. */
export const placesOfPad = (type) => ROOM[type] ?? 1;

/**
 * The unit of a pad, or of a ship, that such a flight can use.
 * @param {{ state: object, tables: object }} ctx
 * @param {{ category: string, side: string, type?: string }} flight
 * @returns {object} the table of the unit. Refused: NOT_FOUND, and WRONG_PAD, where `why` says what is wrong
 */
export function requirePad({ state, tables }, padId, { category, side, type }) {
  const pad = findUnit(state, padId),
    unit = list(get(pad.table, 'units')).find((one) => get(one, 'unitId') === padId);
  const wrong = (why, more) => new Refusal('WRONG_PAD', { padId, why, ...more });
  if (pad.category === 'ship') {
    const ship = get(unit, 'type');
    if (!deckTakes(tables, ship, category, type)) throw wrong(neverStood(tables, ship, type) ? 'never' : 'deck', { ship, type });
  } else {
    if (category !== 'helicopter') throw wrong('plane');
    if (get(unit, 'category') !== 'Heliports') throw wrong('notAPad', { type: get(unit, 'type') });
  }
  if (pad.side !== side) throw wrong('side', { side: pad.side });
  return unit;
}

/** The fields of a point that tie it to a pad. */
export const onPad = (padId) => ({ helipadId: padId, linkUnit: padId });
