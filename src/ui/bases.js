/** The bases that a flight can leave from, or come down on: how much room each has for it, and the operations that give it another one. */
import { distance } from '../core/geo.js';
import { placesOnDeck } from '../core/deck-places.js';
import { deckTakes } from '../core/hulls.js';
import { isAircraft } from '../core/kinds.js';
import { isRunwayUnknown, shortRunwayM } from '../core/runways.js';
import { roomOnPad } from '../core/starts.js';
import { loadTables } from '../core/tables.js';
import { groups } from '../core/views.js';
import { t } from './i18n.js';
import { baseTitle } from './names.js';
import { groupTitle } from './titles.js';
import { distanceText } from './units.js';
import { anyTypeName } from './words.js';

const PAD = 'Heliports';
const PARKS = ['parkingCold', 'parkingHot'];

/** Is the flight parked: on stands, or on a pad or a deck? @param {import('../core/views.js').GroupView} flight */
export const isParked = ({ route: [{ type }] }) => PARKS.includes(type);

/**
 * Which end of a route is meant: where it starts, where it comes down, or both, for a flight that comes back to its base.
 * @typedef {'both' | 'start' | 'end'} End
 * @typedef {{ key: string, isPad: boolean, id: number, name: string, side: string, x: number, y: number, free: number | null,
 *   why: 'side' | 'full' | null, isNow: boolean, short?: { lengthM: number, type: string } }} Base  `free`: the places that it has for
 *   this flight, null where nobody counts them; `why` it is refused; `isNow`: the flight has it already; `short`: its runway is, for this
 *   type, which refuses nothing; `isDeck`: a ship, with the `places` of its deck that are free, `isAtLeast`
 *   when there may be more
 */

/** Is this point on an airfield or a pad? */
export const isOnBase = point => Boolean(point) && (point.airbaseId !== null || point.padUnitId !== null);
const isSame = (a, b) => isOnBase(a) && a.airbaseId === b.airbaseId && a.padUnitId === b.padUnitId;

/** Does it come down where it starts? Its base is then one thing. @param {import('../core/views.js').GroupView} flight */
export const comesHome = ({ route }) => route.length > 1 && isSame(route[0], route.at(-1));

/** The ends that can be given another base, the usual one first; none for what does not fly. @returns {End[]} */
export const endsOf = flight => (!isAircraft(flight.category) ? []
  : [comesHome(flight) && 'both', 'start', flight.route.length > 1 && 'end'].filter(Boolean));

/**
 * Every airfield, those of the enemy too, since a finger may fall on them, and for helicopters the pads of their side.
 * @param {import('../core/store.js').Store} store @param {import('../core/views.js').GroupView} flight @param {End} end
 * @returns {Base[]}
 */
export function basesFor(store, flight, end) {
  const { id: groupId, category, side, units, route } = flight, [{ type: start }] = route, n = units.length, { type } = units[0];
  const isCounted = end !== 'end' && start !== 'runway';
  const roomAt = airbaseId => {
    const answer = isCounted ? store.run('list_stands', { airbaseId, type }) : { ok: false };
    return answer.ok ? answer.stands.filter(({ takenBy }) => takenBy === null || takenBy === groupId).length : null;
  };
  const now = end === 'end' ? route.at(-1) : route[0];
  const judged = base => ({ ...base, isNow: base.id === (base.isPad ? now.padUnitId : now.airbaseId),
    why: ![side, 'neutrals'].includes(base.side) ? 'side' : base.free !== null && base.free < n ? 'full' : null });
  const shortFor = airbaseId => {
    const airfield = store.terrain?.airfields.find(one => one.id === airbaseId);
    if (isRunwayUnknown(airfield, { category })) return { short: {} };
    const lengthM = shortRunwayM(airfield, { type, category }, loadTables());
    return lengthM === null ? {} : { short: { lengthM, type } };
  };
  const fields = store.run('list_airbases', { limit: 1000 }).airbases.filter(({ x }) => x !== undefined)
    .map(({ id, name, x, y, side: theirs }) => judged({ key: `base ${id}`, isPad: false, id, name: baseTitle(name), side: theirs, x, y,
      free: [side, 'neutrals'].includes(theirs) ? roomAt(id) : null, ...shortFor(id) }));
  const tables = loadTables(), theirs = groups(store.state).filter(group => group.side === side),
    roomOn = id => (end === 'end' ? null : roomOnPad({ state: store.state, tables }, id, { category, groupId }));
  const pads = category !== 'helicopter' ? [] : theirs.filter(group => group.category === 'static')
    .flatMap(group => group.units.filter(({ kind }) => kind === PAD).map(({ id, x, y }) => judged({ key: `pad ${id}`, isPad: true, id,
      name: groupTitle(group), side, x, y, free: roomOn(id) })));
  // a deck is never full: those that come after its last place wait for one
  const decks = theirs.filter(group => group.category === 'ship').flatMap(group => group.units
    .filter(ship => deckTakes(tables, ship.type, category, type)).map(({ id, type: ship, name, x, y }) => ({
      ...judged({ key: `deck ${id}`, isPad: true, id, name, side, x, y, free: null }), isDeck: true, places: roomOn(id),
      isAtLeast: placesOnDeck(tables, ship, category).isAtLeast })));
  return [...fields, ...decks, ...pads];
}

/** So many bases are tried before one says that none fits. */
const TRIED = 12;
/**
 * The closest base to one that was refused, with room for the flight and a runway that is long enough: never that one again, nor the one
 * that it has.
 * @param {Base[]} bases @param {Base} refused
 * @param {(base: Base) => boolean} [canTake]  room is not all: an hour that somebody fixed may keep a flight from coming from so far
 * @returns {Base | null}
 */
export const closestFit = (bases, refused, canTake = () => true) => bases
  .filter(({ key, why, isNow, short }) => !why && !isNow && !short && key !== refused.key)
  .sort((a, b) => distance(a, refused) - distance(b, refused)).slice(0, TRIED).find(canTake) ?? null;

/** « Hama : 12 places libres », « Hama : 1 place libre, il en faut 4 », « Hama est à l’autre camp ». @param {Base} base */
export function baseText({ name, free, why, short, isDeck, places, isAtLeast }, count) {
  if (why === 'side') return t('base.enemy', { base: name });
  if (isDeck && places === null) return name;
  if (isDeck) return deckText({ name, places, isAtLeast }, count);
  if (free === 0) return t('base.full', { base: name });
  const text = free === null ? name : t(why ? 'base.short' : 'base.free', { base: name, n: free, count });
  if (!short || why) return text;
  if (!short.type) return t('base.noRunway', { base: text });
  return t('base.runway', { base: text, length: distanceText(short.lengthM), type: anyTypeName(short.type) });
}

/** « CVN-74 : au moins 6 places libres »: how many DCS was seen to put there, which nobody may have tried to pass. */
export const deckText = ({ name, places, isAtLeast }, count) => t(places < count ? 'base.deckFull'
  : isAtLeast && places > 0 ? 'base.freeAtLeast' : 'base.free', { base: name, n: places, count });

/**
 * What gives a flight this base, as the operations of one batch. Its engines stay as they are; one that was in the air is then parked.
 * @param {import('../core/views.js').GroupView} flight @param {End} end @param {{ isPad: boolean, id: number }} base
 * @param {string[]} [stands]  those that the flight takes there, as `set_start` is told of them; on the airfield where it starts already,
 *   they are all that changes
 */
export function baseOperations({ id: groupId, route }, end, { isPad, isDeck, id, x, y }, stands) {
  const place = isPad ? { padId: id } : { airbaseId: id }, [{ type }] = route, last = route.length - 1, home = route[last];
  const stays = PARKS.includes(type) || (type === 'runway' && (!isPad || isDeck)),
    start = stays ? type : type.endsWith('Hot') ? 'parkingHot' : 'parkingCold';
  const lands = isOnBase(home) ? { op: 'set_waypoint', input: { groupId, index: last, type: home.type, ...place } }
    : { op: 'add_waypoint', input: { groupId, point: { pos: { x, y }, type: 'land', ...place } } };
  const isHere = stands && route[0].airbaseId === id;
  return [end !== 'end' && { op: 'set_start', input: { groupId, start, ...place, ...(stands && { stands }) } },
    end !== 'start' && !isHere && lands].filter(Boolean);
}
