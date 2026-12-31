/** When a ship moves or turns, what is on it goes with it, in the same operation: flights, the end of their routes, things on its deck. */
import { assign, get, list, setIn } from './lua.js';
import { findGroup, mapUnits, saveGroup } from './edit.js';
import { normalDeg, radians, turn } from './geo.js';
import { isAircraft, placeOf } from './kinds.js';
import { NO_BASE, headingFields, pointsOf, putRoute } from './route.js';
import { neverStood } from './deck-places.js';
import { deckTakes, hullOf, unitOf } from './hulls.js';
import { indexOf } from './walk.js';
import { NOT_ON_STAND, STARTS, levelAtStart, placesOf } from './starts.js';
import { withOrigin } from './state.js';
import { groups } from './views.js';
import { Refusal } from './refusal.js';

/** The groups of ships that are not what they were, those of before beside them. */
export function shipsThatChanged(before, after) {
  const [{ groups: old }, { all }] = [before, after].map((state) => indexOf(state.docs.mission.root));
  return all
    .filter(({ id, category, table }) => category === 'ship' && old.get(id)?.table !== table)
    .map(({ id, table }) => ({ id, before: old.get(id)?.table ?? null, after: table }));
}

/** The ships that are elsewhere, or on another heading, by the id of their unit: where each was, and where it is. */
function movedShips(before, after) {
  const moved = new Map();
  for (const { before: old, after: now } of shipsThatChanged(before, after)) {
    if (!old) continue;
    const was = new Map(list(get(old, 'units')).map((unit) => [get(unit, 'unitId'), hullOf(unit)]));
    for (const unit of list(get(now, 'units'))) {
      const from = was.get(get(unit, 'unitId')),
        to = hullOf(unit);
      if (from && (from.x !== to.x || from.y !== to.y || from.headingDeg !== to.headingDeg)) moved.set(get(unit, 'unitId'), { from, to });
    }
  }
  return moved;
}

/** A place of the deck after its ship moved. */
function carried({ from, to }, place, isTurned = true) {
  const { x, y } = isTurned ? turn(place, from, to.headingDeg - from.headingDeg) : place;
  return { x: x + to.x - from.x, y: y + to.y - from.y };
}

/** A static of the deck. The DCS editor turns it with its ship only when its place was fixed there (`linkOffset`). */
function staticOn(ship, table) {
  const isTurned = get(table, 'linkOffset') === true,
    by = isTurned ? ship.to.headingDeg - ship.from.headingDeg : 0;
  const placed = (t) => assign(t, carried(ship, placeOf(t), isTurned)),
    turned = (t) => (by ? assign(t, { heading: radians(normalDeg((get(t, 'heading') * 180) / Math.PI + by)) }) : t);
  const unit = turned(placed(get(table, 'units', 1)));
  return setIn(setIn(turned(placed(table)), ['units', 1], unit), ['route', 'points', 1], placed(pointsOf(table)[0]));
}

/** A flight that starts from the ship, or comes back to it: its hours follow. */
function flightOn(ctx, { table, category }, shipOf) {
  const [start] = pointsOf(table),
    ship = shipOf(start);
  const units = !ship ? table
    : mapUnits(table, (unit) => ({
      ...carried(ship, placeOf(unit)),
      ...headingFields(category, normalDeg((get(unit, 'heading') * 180) / Math.PI + ship.to.headingDeg - ship.from.headingDeg)),
    }));
  const points = pointsOf(table).map((point) => (shipOf(point) ? assign(point, carried(shipOf(point), placeOf(point))) : point));
  return putRoute(ctx, { table: units, category }, points).table;
}

/**
 * What `restore_group` would put back goes with the ship too: a thing comes back to its place on the deck, not to where the deck was.
 */
function originFollows(state, id, shipOf, moved) {
  const origin = state.origins?.[id];
  if (!origin || !shipOf(pointsOf(origin.table)[0])) return state;
  try {
    return withOrigin(state, id, Object.freeze({ ...origin, table: moved(origin.table) }));
  } catch (error) {
    if (error instanceof Refusal) return state; // an hour that no longer holds: it stays as it was
    throw error;
  }
}

/**
 * The state where all that was on a ship still is. Refused: UNREACHABLE_TIME, when the ship goes too far for an hour that was fixed.
 * @param {{ terrain: object | null, tables: object }} ctx
 * @param {object} before  the state before the operation
 * @param {object} after  the state after it, where the ships have moved and nothing else
 * @returns {{ state: object, followed: { kind: 'group', id: number }[] }}  the groups that went with a ship
 */
export function followShips(ctx, before, after) {
  const ships = movedShips(before, after);
  if (!ships.size) return { state: after, followed: [] };
  const shipOf = (point) => ships.get(get(point, 'linkUnit')) ?? ships.get(get(point, 'helipadId'));
  const aboard = indexOf(after.docs.mission.root).all
    .filter(({ category, table }) => (category === 'static' || isAircraft(category)) && pointsOf(table).some(shipOf));
  let state = after;
  for (const { id } of aboard) {
    const placement = findGroup(state, id),
      { table, category } = placement;
    const moved = (from) => (category === 'static'
      ? staticOn(shipOf(pointsOf(from)[0]), from)
      : flightOn({ ...ctx, state }, { table: from, category }, shipOf));
    state = originFollows(saveGroup(state, placement, moved(table)), id, shipOf, moved);
  }
  return { state, followed: aboard.map(({ id }) => ({ kind: 'group', id })) };
}

const TURNING_POINT = { ...NO_BASE, ...STARTS.air };

/**
 * The flights of ships that went away: they start in the air where the deck was, and what came down on it turns there. Tied to nothing, DCS
 * would not know where to put them.
 * @param {{ terrain: object | null, tables: object }} ctx
 * @param {object} state  without the ships
 * @param {number[]} unitIds  those of the ships
 * @returns {{ state: object, left: { groupId: number, name: string }[] }}
 */
export function leaveDecks(ctx, state, unitIds) {
  const gone = new Set(unitIds),
    isTiedThere = ({ category, route }) => isAircraft(category) && route.some((p) => gone.has(p.padUnitId)),
    left = unitIds.length ? groups(state).filter(isTiedThere) : [];
  let next = state;
  for (const { id, category, route, units, headingDeg } of left) {
    const placement = findGroup(next, id),
      level = levelAtStart(ctx, { category, start: 'air', level: route.find((p) => p.padUnitId === null && p.airbaseId === null) }),
      { speed: _, ...height } = level;
    const isIn = gone.has(route[0].padUnitId),
      places = isIn && placesOf(ctx, { category, type: units[0].type, count: units.length, start: 'air', pos: route[0], headingDeg });
    const table = isIn ? mapUnits(placement.table, (unit, i) => ({ ...NOT_ON_STAND, ...places[i], ...level })) : placement.table;
    const points = pointsOf(table).map((point, i) => (
      gone.has(padOf(point)) ? assign(point, { ...TURNING_POINT, ...(i ? height : level) }) : point));
    next = saveGroup(next, placement, putRoute({ ...ctx, state: next }, { table, category }, points).table);
  }
  return { state: next, left: left.map(({ id, name }) => ({ groupId: id, name })) };
}

/** The unit that a point is tied to, a pad or a ship, or undefined. */
export const padOf = (point) => get(point, 'helipadId');

/**
 * Refuses another type for a flight whose route starts from a deck, or comes down on one, that does not take it: WRONG_PAD, `why` deck, or
 * never.
 * @param {{ state: object, tables: object }} ctx
 * @param {{ category: string, table: object }} flight
 */
export function requireDecks({ state, tables }, { category, table }, type) {
  const { units } = indexOf(state.docs.mission.root);
  for (const padId of new Set(pointsOf(table).map(padOf))) {
    const pad = units.get(padId);
    if (pad?.category !== 'ship') continue;
    const ship = get(unitOf(pad.table, padId), 'type');
    if (deckTakes(tables, ship, category, type)) continue;
    const why = neverStood(tables, ship, type) ? 'never' : 'deck';
    throw new Refusal('WRONG_PAD', { padId, why, ship, type, groupId: get(table, 'groupId') });
  }
}

/** Refuses another type for a ship that has a flight on its deck, or coming to it, that this one does not take: WRONG_PAD, `why` aboard. */
export function requireAboard({ state, tables }, padId, was, ship) {
  for (const { category, table } of indexOf(state.docs.mission.root).all) {
    if (!isAircraft(category) || !pointsOf(table).some((point) => padOf(point) === padId)) continue;
    const takes = (one, unit) => deckTakes(tables, one, category, get(unit, 'type'));
    const lost = list(get(table, 'units')).find((unit) => takes(was, unit) && !takes(ship, unit));
    if (lost) throw new Refusal('WRONG_PAD', { padId, why: 'aboard', ship, type: get(lost, 'type'), groupId: get(table, 'groupId') });
  }
}

/**
 * The copies of the flights of a ship, or of a pad, that was copied with them: they start from the copy, and come back to it.
 * @param {{ terrain: object | null, tables: object }} ctx
 * @param {object} state  where the copies are tied to one another already
 * @param {number[]} groupIds  those of the copies
 * @param {number[]} unitIds  those of their units
 */
export function boardCopies(ctx, state, groupIds, unitIds) {
  const { units } = indexOf(state.docs.mission.root),
    pads = new Map(unitIds.filter((id) => !isAircraft(units.get(id).category)).map((id) => [id, placeOf(unitOf(units.get(id).table, id))]));
  const placeFor = (point) => pads.get(padOf(point));
  let next = state;
  for (const id of groupIds) {
    const placement = findGroup(next, id),
      { table, category } = placement,
      points = pointsOf(table);
    if (!isAircraft(category) || !points.some(placeFor)) continue;
    const from = placeOf(points[0]),
      to = placeFor(points[0]) ?? from;
    const placed = mapUnits(table, (unit) => ({ x: get(unit, 'x') + to.x - from.x, y: get(unit, 'y') + to.y - from.y }));
    const { table: routed } = putRoute({ ...ctx, state: next }, { table: placed, category },
      points.map((point) => (placeFor(point) ? assign(point, placeFor(point)) : point)));
    next = saveGroup(next, placement, routed);
  }
  return next;
}
