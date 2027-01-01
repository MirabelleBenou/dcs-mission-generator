/**
 * Where DCS is expected to put the aircraft that start from a ship. The aircraft of a sort, helicopters or planes, take places in an order
 * of the ship (`tables.decks.order`), in the order of the mission file, group after group, whatever number (`parking`, `parking_id`) the
 * file holds for them, as long as the deck has this number: a group where somebody has another one was left off the deck. Past the places
 * that were seen taken, nobody knows, nor from the first aircraft that is ready for takeoff on the deck. Seen with one country, starts at
 * the start of the mission, no player on a network, and numbers that say otherwise on helicopters only: `unseen` says what goes beyond.
 */
import { hasStood, planOfDeck } from './deck-places.js';
import { offset } from './geo.js';
import { shipInfo } from './hulls.js';
import { isAircraft } from './kinds.js';

const ON_DECK = ['parkingCold', 'parkingHot', 'runway'];

/** @typedef {{ spot: string, x: number, y: number, number: string | null, headingDeg: number | null }} DeckSpot  `x`: ahead, `y`: right */

/**
 * The aircraft that start from a ship, in the order of the file, each with its expected place, or null. On a ship with a plan,
 * `isUnverified` says that nobody saw where this one goes: past the places that were seen taken, a plane that a catapult takes, or, of its
 * sort, an aircraft that is ready for takeoff on the deck and all those after it.
 * `place` is null without it for an aircraft that DCS leaves off the deck.
 * @param {import('./views.js').GroupView[]} all  the groups, in the order of the file
 * @param {{ id: number, type: string }} ship  its unit
 * @returns {{ group: import('./views.js').GroupView, unit: import('./views.js').UnitView, index: number, place: DeckSpot | null,
 *   isUnverified: boolean }[]}
 */
export function deckOrder(all, ship, tables) {
  const plan = planOfDeck(tables, ship.type), isCatapult = shipInfo(tables, ship.type)?.deck === 'catapult', taken = {}, lost = new Set();
  const aboard = all.filter(({ category, route }) => isAircraft(category) && route[0]?.padUnitId === ship.id
    && ON_DECK.includes(route[0].type));
  const lacks = (category, { type, stand }) => stand !== null && hasStood(tables, ship.type, type)
    && !plan[category].some(([, , , number]) => String(number) === stand);
  return aboard.flatMap((group) => group.units.map((unit, index) => {
    const { category, route: [{ type }] } = group, one = { group, unit, index, place: null, isUnverified: Boolean(plan) };
    if (!plan || (category === 'plane' && type === 'runway' && isCatapult)) return one;
    if (group.units.some((other) => lacks(category, other))) return { ...one, isUnverified: false };
    if (type === 'runway') lost.add(category);
    if (lost.has(category)) return one;
    const rank = taken[category] ?? 0, seen = tables.decks.order[ship.type]?.[category][rank];
    taken[category] = rank + 1;
    const [name, x, y, number, headingDeg = null] = plan[category].find(([spot]) => spot === seen) ?? [];
    if (name === undefined) return one;
    return { ...one, isUnverified: false, place: { spot: name, x, y, number: number === null ? null : String(number), headingDeg } };
  }));
}

/** What of the aircraft of a deck was never tried in DCS: 'countries', 'late', 'players', 'planeNumbers'. */
export function unseen(order) {
  const groups = order.map(({ group }) => group);
  return [
    new Set(groups.map(({ countryId }) => countryId)).size > 1 && 'countries',
    groups.some(({ lateActivation, route }) => lateActivation || route[0].etaS > 0) && 'late',
    order.some(({ unit }) => unit.skill === 'Client') && 'players',
    order.some(({ group, unit, place }) => group.category === 'plane' && place && unit.stand !== null && unit.stand !== place.number)
      && 'planeNumbers',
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
