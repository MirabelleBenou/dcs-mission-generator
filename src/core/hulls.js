/** What a type of ship is, from `tables.ships`: its hull, the water that it needs, its deck and who may use it. */
import { get, list } from './lua.js';
import { neverStood } from './deck-places.js';
import { degrees, distance, offset } from './geo.js';
import { requireGround } from './ground.js';
import { isAircraft, placeOf } from './kinds.js';
import { countryHas, typeInfo } from './tables.js';
import { Refusal } from './refusal.js';

const HULL_ENDS = [-0.45, 0.45]; // of the length: the very tip of a bow may be over a quay

/** What the tables know of a type of ship, or null. */
export const shipInfo = (tables, type) => typeInfo(tables, 'ship', type);

/** Has this type a deck, or a pad, that some aircraft can use? */
export const hasDeck = (tables, type) => Boolean(shipInfo(tables, type)?.deck);

/**
 * May this aircraft start from such a ship, and come down on it? A helicopter goes on every deck but those where DCS put none of its type
 * when it was tried: it stays in the air behind the ship, for good.
 */
export function deckTakes(tables, shipType, category, type) {
  const deck = shipInfo(tables, shipType)?.deck;
  if (!deck || !isAircraft(category)) return false;
  return category === 'helicopter' ? !neverStood(tables, shipType, type) : tables.ships.decks[deck].includes(type);
}

/** Refuses a hull that does not fit in the water, one end after the other: BAD_GROUND, OUTSIDE_THEATRE. */
export function requireHull({ terrain, tables }, { type, x, y, headingDeg }, said = {}) {
  requireGround(terrain, 'ship', { x, y }, {}, { ...said, type });
  const lengthM = shipInfo(tables, type)?.sizeM[0] ?? 0;
  for (const end of HULL_ENDS) requireGround(terrain, 'ship', offset({ x, y }, headingDeg, end * lengthM), {}, { ...said, type });
}

/** A ship of this type, for this country. Refused: UNKNOWN_TYPE, TYPE_NOT_IN_COUNTRY, and what requireHull() refuses. */
export function requireShip(ctx, { type, country }, place, said = {}) {
  if (!shipInfo(ctx.tables, type)) throw new Refusal('UNKNOWN_TYPE', { category: 'ship', type });
  if (!countryHas(ctx.tables, country, 'ship', type)) throw new Refusal('TYPE_NOT_IN_COUNTRY', { country, type });
  if (place) requireHull(ctx, { ...place, type }, said);
}

/** Refuses two hulls that would touch as they turn: TOO_TIGHT, with the least distance between their middles. */
export function requireApart(tables, units) {
  const half = ({ type }) => (shipInfo(tables, type)?.sizeM[0] ?? 0) / 2;
  units.forEach((one, i) => {
    for (const other of units.slice(i + 1)) {
      const minimum = Math.ceil(half(one) + half(other));
      if (distance(one, other) < minimum) throw new Refusal('TOO_TIGHT', { minimum });
    }
  });
}

/** The table of a unit in that of its group, or undefined. */
export const unitOf = (table, unitId) => list(get(table, 'units')).find((unit) => get(unit, 'unitId') === unitId);

/** A unit of a group of ships as requireHull() and requireApart() take it. */
export const hullOf = (unit) => ({ type: get(unit, 'type'), ...placeOf(unit), headingDeg: degrees(get(unit, 'heading') ?? 0) });
