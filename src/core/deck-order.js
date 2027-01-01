/**
 * Where DCS is expected to put the aircraft that start from a ship. It reads no number of the file (`parking`, `parking_id`): the aircraft
 * of a sort, helicopters or planes, take its first places of the plan, in the order of the mission file, group after group. Seen in DCS
 * with one country, starts at the start of the mission and no player on a network: `unseen` says what of a deck goes beyond.
 */
import { planOfDeck } from './deck-places.js';
import { offset } from './geo.js';
import { shipInfo } from './hulls.js';
import { isAircraft } from './kinds.js';

const ON_DECK = ['parkingCold', 'parkingHot', 'runway'];

/** @typedef {{ spot: string, x: number, y: number, number: string | null, headingDeg: number | null }} DeckSpot  `x`: ahead, `y`: right */

/**
 * The aircraft that start from a ship, in the order of the file, each with its expected place: null on a ship without a plan, past the last
 * place of the plan, and for a plane that a catapult takes.
 * @param {import('./views.js').GroupView[]} all  the groups, in the order of the file
 * @param {{ id: number, type: string }} ship  its unit
 * @returns {{ group: import('./views.js').GroupView, unit: import('./views.js').UnitView, index: number, place: DeckSpot | null }[]}
 */
export function deckOrder(all, ship, tables) {
  const plan = planOfDeck(tables, ship.type), isCatapult = shipInfo(tables, ship.type)?.deck === 'catapult', taken = {};
  const aboard = all.filter(({ category, route }) => isAircraft(category) && route[0]?.padUnitId === ship.id
    && ON_DECK.includes(route[0].type));
  return aboard.flatMap((group) => group.units.map((unit, index) => {
    const { category, route: [{ type }] } = group;
    if (category === 'plane' && type === 'runway' && isCatapult) return { group, unit, index, place: null };
    const rank = taken[category] ?? 0, spot = plan?.[category][rank];
    taken[category] = rank + 1;
    const [name, x, y, number, headingDeg = null] = spot ?? [];
    return { group, unit, index, place: spot ? { spot: name, x, y, number: number === null ? null : String(number), headingDeg } : null };
  }));
}

/** What of the aircraft of a deck was never tried in DCS: 'countries', 'late', 'players'. */
export function unseen(order) {
  const groups = order.map(({ group }) => group);
  return [
    new Set(groups.map(({ countryId }) => countryId)).size > 1 && 'countries',
    groups.some(({ lateActivation, route }) => lateActivation || route[0].etaS > 0) && 'late',
    order.some(({ unit }) => unit.skill === 'Client') && 'players',
  ].filter(Boolean);
}

/**
 * Where each aircraft of the decks is expected, by the id of its unit, in the metres of the game.
 * @param {import('./views.js').GroupView[]} all
 * @returns {Map<number, { x: number, y: number, headingDeg: number }>}
 */
export function deckSpots(all, tables) {
  const ships = all.filter(({ category }) => category === 'ship').flatMap(({ units }) => units);
  return new Map(ships.flatMap((ship) => deckOrder(all, ship, tables).filter(({ place }) => place).map(({ unit, place }) => [unit.id,
    { ...offset(ship, ship.headingDeg, place.x, place.y), headingDeg: (ship.headingDeg + (place.headingDeg ?? 0)) % 360 }])));
}
