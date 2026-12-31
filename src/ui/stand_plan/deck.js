/**
 * What each place on the deck of a ship is for one aircraft of a flight, and which numbers the flight then asks for. The bow is up: a place
 * is `x` metres ahead of the point of the ship and `y` to starboard, as an airfield has its stands north and east. No page here.
 */
import { placesOnDeck, planOfDeck } from '../../core/deck-places.js';
import { distance } from '../../core/geo.js';
import { NO_NUMBER, freeOnPad } from '../../core/starts.js';
import { groupOfUnit, groups } from '../../core/views.js';

/** The ship that a flight starts from, or null. @returns {import('../../core/views.js').UnitView | null} */
export function shipUnder(state, { route: [start] }) {
  const group = start.padUnitId === null ? null : groupOfUnit(state, start.padUnitId);
  return group?.category === 'ship' ? group.units.find(({ id }) => id === start.padUnitId) : null;
}

const standsIn = (plan, category) => plan[category].map(([spot, x, y, number]) => ({ id: `${category} ${spot}`, name: spot, sort: category,
  number: number === null ? null : String(number), x, y, sheltered: false }));

/** The other flights of a sort that start from this ship. */
const othersOn = (state, padId, flight, category) => groups(state)
  .filter(one => one.id !== flight.id && one.category === category && one.route[0]?.padUnitId === padId);

/**
 * The places of the deck for the sort of aircraft of the flight, and those of the other sort that somebody has: `next` is one that has no
 * number. The places that nobody chose have no holder that we know.
 * @param {{ state: object, tables: object }} ctx
 * @param {import('../../core/views.js').GroupView} flight
 * @param {number} index  of the aircraft in the flight
 * @returns {import('./model.js').Seen[]}
 */
export function placesSeen({ state, tables }, flight, index) {
  const { id: padId, type } = shipUnder(state, flight), plan = planOfDeck(tables, type), { category } = flight;
  const holdersOf = (its, number) => (number === null ? [] : othersOn(state, padId, flight, its)
    .filter(({ units }) => units.some(({ stand }) => stand === number)).map(({ id }) => id));
  const own = standsIn(plan, category).map(stand => {
    const of = stand.number === null ? -1 : flight.units[index]?.stand === stand.number ? index
      : flight.units.findIndex(one => one.stand === stand.number);
    const holders = holdersOf(category, stand.number);
    const kind = of >= 0 ? (of === index ? 'own' : 'flight') : stand.number === null ? 'next' : holders.length ? 'taken' : 'free';
    return { stand, kind, n: of >= 0 ? of + 1 : null, holders };
  });
  const other = category === 'plane' ? 'helicopter' : 'plane';
  const theirs = standsIn(plan, other).map(stand => ({ stand, kind: 'taken', n: null, holders: holdersOf(other, stand.number) }));
  return [...own, ...theirs.filter(({ holders }) => holders.length)];
}

/** The flights whose aircraft DCS places itself on this deck, for want of a number, and how many of each. */
export const withoutNumber = ({ state }, flight) => {
  const { id: padId } = shipUnder(state, flight);
  return groups(state).filter(({ category, route }) => ['plane', 'helicopter'].includes(category) && route[0]?.padUnitId === padId)
    .map(group => ({ group, count: group.units.filter(({ stand }) => stand === null).length })).filter(({ count }) => count > 0);
};

const asked = numbers => numbers.map(number => number ?? NO_NUMBER);
const numbersOf = ({ units }) => units.map(({ stand }) => stand);

/** What `set_start` is told so that the aircraft `index` takes `target`, whose number is free: the others keep theirs, or have none. */
export function numbersToTake({ state, tables }, flight, index, { number }) {
  const known = placesOnDeck(tables, shipUnder(state, flight).type, flight.category).numbers;
  return asked(numbersOf(flight).map((own, i) => (i === index ? number : known.includes(own) ? own : null)));
}

/** The aircraft `index` stays, the others take the free numbers closest to it, and those that find none have none. */
export function numbersBeside({ state, tables }, flight, index) {
  const { id: padId, type } = shipUnder(state, flight), places = standsIn(planOfDeck(tables, type), flight.category);
  const own = places.find(({ number }) => number !== null && number === flight.units[index].stand);
  if (!own) return null;
  const free = freeOnPad({ state, tables }, padId, { category: flight.category, groupId: flight.id });
  const closest = places.filter(one => one !== own && free.includes(one.number)).sort((a, b) => distance(a, own) - distance(b, own));
  return asked(flight.units.map((_, i) => (i === index ? own : closest.shift())?.number ?? null));
}
