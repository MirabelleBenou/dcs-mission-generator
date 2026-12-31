/** When a ship moves or turns, what is on it goes with it, in the same operation: flights, the end of their routes, things on its deck. */
import { assign, get, list, setIn } from './lua.js';
import { findGroup, mapUnits, saveGroup } from './edit.js';
import { normalDeg, radians, turn } from './geo.js';
import { isAircraft, placeOf } from './kinds.js';
import { headingFields, pointsOf, putRoute } from './route.js';
import { hullOf } from './hulls.js';
import { indexOf } from './walk.js';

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
    const next = category === 'static' ? staticOn(shipOf(pointsOf(table)[0]), table) : flightOn({ ...ctx, state }, placement, shipOf);
    state = saveGroup(state, placement, next);
  }
  return { state, followed: aboard.map(({ id }) => ({ kind: 'group', id })) };
}
