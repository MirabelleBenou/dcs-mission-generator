/**
 * What there is room for on the deck of a ship. A thing has a size; the places where the aircraft of the mission leave and come back have
 * room around them; a ship has its lifts, its catapults and its landing area. Everything is in the metres of the deck: `x` ahead of the
 * point of the ship, `y` to starboard, and the headings are from that of the ship.
 */
import { deckOrder } from './deck-order.js';
import { planOfDeck } from './deck-places.js';
import { areaOf, boxAt, discAt, gapM, isInside, lineOf } from './gaps.js';
import { normalDeg, turn } from './geo.js';
import { isAircraft } from './kinds.js';
import { get } from './lua.js';
import { stockView } from './stocks.js';
import { typeInfo } from './tables.js';
import { LANDS } from './route.js';
import { groupOfUnit, groups } from './views.js';
import { Refusal } from './refusal.js';

/**
 * @typedef {{ type: string, x: number, y: number, headingDeg: number }} Piece
 * @typedef {{ spot: string, x: number, y: number, reachM: number, why: 'leaves' | 'returns' | 'mayCome', groupIds: number[] }} Reached
 *   a place where an aircraft is expected, or may be; `groupIds`: the flights that it is kept for
 * @typedef {{ code: 'outside' | 'island' | 'lift' | 'catapult' | 'runway' | 'flight' | 'static', groupIds: number[],
 *   spot?: string }} Problem
 */

/** Two things that stand side by side. */
const APART_M = 0.1;
/** The skids or the wheels of a helicopter, and its body: the disc of its rotor is over them. */
const BODY_SHARE = 0.8, BODY_M = 3;
const UNKNOWN_M = [20, 16], SMALL_M = [1, 1];
/** Parked with its tail over the edge, to starboard. */
export const INBOARD_DEG = 270;

/** What the life of such a deck is made of (`tables.lifeDecks`), or null. */
export const lifeDeckOf = ({ lifeDecks }, shipType) => lifeDecks.decks.find(({ types }) => types.includes(shipType)) ?? null;

/** A point of the map, seen from the ship. */
export function fromShip(ship, point) {
  const { x, y } = turn(point, ship, -ship.headingDeg);
  return { x: x - ship.x, y: y - ship.y };
}

const sizeOf = (tables, type) => ['helicopter', 'plane', 'static', 'vehicle'].map((category) => ({ category,
  sizeM: typeInfo(tables, category, type)?.sizeM })).find(({ sizeM }) => sizeM) ?? { category: null, sizeM: SMALL_M };

/** All that a thing covers: its box; for a helicopter, its body and the disc of its rotor. */
function coverOf(tables, { type, headingDeg, ...at }) {
  const { category, sizeM: [length, width] } = sizeOf(tables, type);
  if (category !== 'helicopter') return [boxAt(at, headingDeg, [length, width])];
  return [boxAt(at, headingDeg, [length, BODY_M]), discAt(at, width / 2)];
}

/** What of it rests on the deck. */
function footOf(tables, { type, headingDeg, ...at }) {
  const { category, sizeM: [length, width] } = sizeOf(tables, type);
  return boxAt(at, headingDeg, category === 'helicopter' ? [length * BODY_SHARE, BODY_M] : [length, width]);
}

const closest = (some, others) => Math.min(...some.flatMap((one) => others.map((other) => gapM(one, other))));

/**
 * Who uses the deck: the flights that start from it, and those that come down on it. `sort`: what there is to reckon with; `isOpen`: others
 * may come during the game, and nobody knows where they appear.
 */
function usersOf(state, ship, tables) {
  const all = groups(state).filter(({ category }) => isAircraft(category));
  const leaving = deckOrder(all, ship, tables), leavingIds = new Set(leaving.map(({ group }) => group.id));
  const endsElsewhere = ({ route }) => route.slice(1).some(({ type, padUnitId }) => LANDS.includes(type) && padUnitId !== ship.id);
  const returning = all.filter((group) => group.route.slice(1).some(({ padUnitId }) => padUnitId === ship.id)
    || (leavingIds.has(group.id) && !endsElsewhere(group)));
  const { warehouses } = state.docs, stock = warehouses && stockView(get(warehouses.root, 'warehouses', ship.id));
  const isOpen = Boolean(stock?.dynamicSpawn);
  const flights = [...new Set([...leaving.map(({ group }) => group), ...returning])];
  const has = (category) => flights.some((group) => group.category === category);
  return { leaving, returning, flights, isOpen, sort: isOpen || has('plane') ? 'plane' : has('helicopter') ? 'helicopter' : 'none' };
}

const nearestTo = (places, [x, y]) => places.reduce((best, one) => (Math.hypot(one[1] - x, one[2] - y)
  < Math.hypot(best[1] - x, best[2] - y) ? one : best))[0];

/** The places of a deck where somebody is expected, or may be. @returns {Reached[]} */
function reachedOn({ leaving, returning, isOpen }, plan, ship, tables) {
  const { marginM, besideM } = tables.lifeDecks;
  const reachOf = (units) => Math.max(marginM, ...units.map(({ type }) => sizeOf(tables, type)).map(({ category, sizeM }) => (
    (category ? sizeM : UNKNOWN_M)[0] / 2 + besideM)));
  const at = (category, asked, why, units, some) => {
    // DCS puts some of those that come back beside its own places: they are then called after the nearest one
    const [spot, x, y] = Array.isArray(asked) ? [nearestTo(plan[category], asked), ...asked]
      : plan[category].find(([name]) => name === asked);
    return { spot, x, y, reachM: reachOf(units), why, groupIds: [...new Set(some.map(({ id }) => id))] };
  };
  return ['helicopter', 'plane'].flatMap((category) => {
    const ours = leaving.filter(({ group }) => group.category === category);
    const back = returning.filter((group) => group.category === category);
    const everywhere = (why, some) => plan[category].map(([spot]) => at(category, spot, why, some.flatMap(({ units }) => units), some));
    if (isOpen) return everywhere('mayCome', []);
    const spots = ours.filter(({ place }) => place).map(({ place, unit, group }) => at(category, place.spot, 'leaves', [unit], [group]));
    const unknown = ours.filter(({ isUnverified }) => isUnverified).map(({ group }) => group);
    const order = category === 'helicopter' ? plan.helicopter.slice(2).map(([spot]) => spot) : lifeDeckOf(tables, ship.type)?.returns ?? [];
    // who comes back finds the places of those who are still there taken, and goes to the next
    const stay = ours.filter(({ group, place }) => !back.includes(group) && order.includes(place?.spot)).length;
    const count = back.length ? back.reduce((sum, { units }) => sum + units.length, 0) + stay : 0;
    const units = back.flatMap((group) => group.units);
    const landed = count > order.length ? everywhere('returns', back)
      : order.slice(0, count).map((spot) => at(category, spot, 'returns', units, back));
    return [...spots, ...landed, ...(unknown.length ? everywhere('leaves', unknown) : [])];
  });
}

/** The statics that are tied to a ship, where they stand on its deck. */
export const staticsOn = (state, ship) => groups(state)
  .filter(({ category, units: [unit] }) => category === 'static' && unit?.linkedTo === ship.id)
  .map((group) => ({ group, type: group.units[0].type, ...fromShip(ship, group.units[0]),
    headingDeg: normalDeg(group.units[0].headingDeg - ship.headingDeg) }));

const isOnDeck = ({ outline }, place) => isInside(place, areaOf(outline));

/** The unit of a ship by its id, or null. @returns {import('./views.js').UnitView | null} */
export function shipOn(state, unitId) {
  const group = groupOfUnit(state, unitId);
  return group?.category === 'ship' ? group.units.find(({ id }) => id === unitId) : null;
}

/** The ship whose deck has this place. Refused: NO_DECK_THERE. */
export function requireOnDeck(state, tables, { shipId, x, y }) {
  const ship = shipOn(state, shipId), plan = ship && planOfDeck(tables, ship.type);
  const why = !ship ? 'ship' : !plan ? 'plan' : isOnDeck(plan, { x, y }) ? null : 'outside';
  if (why) throw new Refusal('NO_DECK_THERE', { shipId, why, ...(ship && { ship: ship.type }) });
  return ship;
}

/**
 * The room on the deck of a ship, or null for one without a plan.
 * @param {import('./state.js').State} state @param {import('./views.js').UnitView} ship @param {object} tables
 * @returns {{ plan: object, sort: 'none' | 'helicopter' | 'plane', isOpen: boolean, flights: import('./views.js').GroupView[],
 *   back: number, reached: Reached[], statics: ({ group: object } & Piece)[], problemsOf: (piece: Piece, standing?: Piece[]) => Problem[]
 * } | null}
 *   `back`: how many planes come back to it; `problemsOf`: why a thing would not stand well there, the worst first; `standing`: what is
 * there already, `statics` without it
 */
export function deckRoom(state, ship, tables) {
  const plan = planOfDeck(tables, ship.type);
  if (!plan) return null;
  const users = usersOf(state, ship, tables), reached = reachedOn(users, plan, ship, tables), statics = staticsOn(state, ship);
  const of = (...kinds) => plan.lines.filter(([name]) => kinds.includes(name)).map(([, path]) => lineOf(path));
  const island = plan.island.map(areaOf), fixed = [['lift', plan.lifts.map(areaOf)], ['catapult', of('catapult', 'ski_jump')],
    ['runway', plan.runway ? [areaOf(plan.runway)] : of('tram')]];
  const zones = reached.map((place) => ({ place, zone: [discAt(place, place.reachM)] }));
  function problemsOf(piece, standing = statics) {
    const foot = footOf(tables, piece), cover = coverOf(tables, piece);
    const hit = zones.filter(({ zone }) => closest(cover, zone) < 0).map(({ place }) => place);
    const beside = standing.filter((other) => closest(cover, coverOf(tables, other)) < APART_M);
    return [
      ...(isOnDeck(plan, piece) ? [] : [{ code: 'outside', groupIds: [] }]),
      ...hit.map(({ spot, groupIds }) => ({ code: 'flight', spot, groupIds })),
      ...(island.length && closest(cover, island) <= 0 ? [{ code: 'island', groupIds: [] }] : []),
      ...fixed.filter(([, shapes]) => shapes.some((shape) => gapM(foot, shape) <= 0)).map(([code]) => ({ code, groupIds: [] })),
      ...(beside.length ? [{ code: 'static', groupIds: beside.flatMap(({ group }) => (group ? [group.id] : [])) }] : []),
    ];
  }
  const back = users.returning.filter(({ category }) => category === 'plane').reduce((sum, { units }) => sum + units.length, 0);
  return { plan, sort: users.sort, isOpen: users.isOpen, flights: users.flights, back, reached, statics, problemsOf };
}

/**
 * The places of a deck that life takes, in order, as it is used.
 * @returns {{ spot: string, x: number, y: number, headingDeg: number, tried: string | null, mostBack: number }[]}  `tried`: the type that
 *   DCS was given there; `mostBack`: with more planes that come back, nobody knows where they go
 */
export function lifePlaces(tables, shipType, sort) {
  const plan = planOfDeck(tables, shipType), known = plan ? [...plan.plane, ...plan.helicopter] : [];
  return (lifeDeckOf(tables, shipType)?.places[sort].at ?? []).map((entry) => {
    const [spot, turnedDeg, tried = null, mostBack = Infinity] = [entry].flat();
    const [, x, y, , headingDeg = INBOARD_DEG] = known.find(([name]) => name === spot);
    return { spot, x, y, headingDeg: turnedDeg ?? headingDeg, tried, mostBack };
  });
}

/** May the page give life to this deck as it is used: has DCS shown that it hinders nobody? */
export function isDeckOpen(tables, shipType, sort) {
  const places = lifeDeckOf(tables, shipType)?.places[sort];
  return Boolean(places) && (sort === 'none' || places.open);
}
