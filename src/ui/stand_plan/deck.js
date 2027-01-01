/**
 * What the plan of a deck shows: where DCS is expected to put each aircraft that starts from the ship. Nothing is chosen there. The bow
 * is up: a place is `x` metres ahead of the point of the ship and `y` to starboard, as an airfield has its stands north and east. No page
 * here.
 */
import { deckOrder, unseen } from '../../core/deck-order.js';
import { planOfDeck } from '../../core/deck-places.js';
import { staticsOn } from '../../core/deck-room.js';
import { groupOfUnit, groups } from '../../core/views.js';

/** The ship that a flight starts from, or null. @returns {import('../../core/views.js').UnitView | null} */
export function shipUnder(state, { route: [start] }) {
  const group = start.padUnitId === null ? null : groupOfUnit(state, start.padUnitId);
  return group?.category === 'ship' ? group.units.find(({ id }) => id === start.padUnitId) : null;
}

const standsIn = (plan, category) => plan[category].map(([spot, x, y, number]) => ({ id: `${category} ${spot}`, name: spot, sort: category,
  number: number === null ? null : String(number), x, y, sheltered: false }));

const orderOn = ({ state, tables }, flight) => deckOrder(groups(state), shipUnder(state, flight), tables);

/**
 * The expected place of each aircraft of the flight, as `deckOrder` says it.
 * @returns {{ place: import('../../core/deck-order.js').DeckSpot | null, isUnverified: boolean }[]}
 */
export const expectedOf = (ctx, flight) => {
  const order = orderOn(ctx, flight);
  return flight.units.map(({ id }) => order.find(({ unit }) => unit.id === id) ?? { place: null, isUnverified: false });
};

/**
 * The places of the deck for the sort of aircraft of the flight, and those of the other sort where somebody is expected: `next` is one
 * where nobody is; `static`, a thing that stands on the deck.
 * @param {{ state: object, tables: object }} ctx
 * @param {import('../../core/views.js').GroupView} flight
 * @param {number} index  of the aircraft in the flight
 * @returns {import('./model.js').Seen[]}
 */
export function placesSeen(ctx, flight, index) {
  const ship = shipUnder(ctx.state, flight), plan = planOfDeck(ctx.tables, ship.type), order = orderOn(ctx, flight);
  const seen = category => plan[category].map(([spot, x, y]) => {
    const there = order.find(one => one.group.category === category && one.place?.spot === spot);
    const of = there?.group.id === flight.id ? there.index : null;
    const kind = !there ? 'next' : of === null ? 'taken' : of === index ? 'own' : 'flight';
    return { stand: { id: `${category} ${spot}`, name: spot, sheltered: false, x, y }, kind, n: of === null ? null : of + 1,
      holders: there && of === null ? [there.group.id] : [] };
  });
  const standing = staticsOn(ctx.state, ship).map(({ group, x, y }) => ({ stand: { id: `static ${group.id}`, name: '', sheltered: false, x, y },
    kind: 'static', n: null, holders: [group.id] }));
  return [...seen(flight.category), ...seen(flight.category === 'plane' ? 'helicopter' : 'plane').filter(({ kind }) => kind !== 'next'),
    ...standing];
}

/**
 * What else there is to say of a deck: the places of the other flights (null: not verified), the aircraft of this one whose place is not
 * verified, the numbers of the file that say otherwise than the expected places, and what was never tried.
 * @returns {{ others: { group: object, spots: (string | null)[] }[], unverified: number[], unused: { n: number, number: string }[],
 *   unseen: string[] }}
 */
export function deckNotes(ctx, flight) {
  const order = orderOn(ctx, flight), expected = expectedOf(ctx, flight);
  const others = new Map();
  for (const { group, place, isUnverified } of order) {
    if (group.id !== flight.id && (place || isUnverified)) others.set(group, [...(others.get(group) ?? []), place?.spot ?? null]);
  }
  return {
    others: [...others].map(([group, spots]) => ({ group, spots })),
    unverified: expected.flatMap(({ isUnverified }, i) => (isUnverified ? [i + 1] : [])),
    unused: flight.units.flatMap(({ stand }, i) => (expected[i].place && stand !== null && stand !== expected[i].place.number
      ? [{ n: i + 1, number: stand }] : [])),
    unseen: unseen(order),
  };
}
