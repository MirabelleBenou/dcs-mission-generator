/**
 * The helicopter that guards a ship, ready to pick a crew up from the sea. DCS has no order for it that is known to work with a ship, so
 * it flies a route beside that of the ship, at the same hours. The note `rescueOf` ties the two: when the ship changes, its route is made
 * again.
 */
import { assign, get, setIn } from './lua.js';
import { distance, headingTo, normalDeg, offset } from './geo.js';
import { findGroup, mapUnits, saveGroup } from './edit.js';
import { command, entriesOf } from './entries.js';
import { jobOf } from './jobs.js';
import { KMH } from './kinds.js';
import { isParked, pointsOf, putRoute, waypoint } from './route.js';
import { shipsThatChanged } from './decks.js';
import { withGroupMeta } from './state.js';
import { countryHas } from './tables.js';
import { clock, groupById, groupOfUnit, groups } from './views.js';
import { indexOf } from './walk.js';

/** Two hundred metres away, behind and to the right, sixty metres above the sea. */
const STATION = { aheadM: -141, rightM: 141 };
export const RESCUE_ALT_M = 60;
/** Beside a ship that has stopped it flies a circle, and further, so as not to pass over the deck. */
const CIRCLE = { rightM: 1500, speedKmh: 90 };
const SAME_PLACE_M = 1;
/** How fast it goes from one station of a corner to the other. */
const CROSS_KMH = 150;
/** Somebody may have moved a point a little: it is still told as it was. */
const ON_STATION_M = 50;

/** The helicopters that a country of that year has for it, the usual one first. */
export function rescueTypes(tables, country, year) {
  return Object.entries(tables.ships.rescue)
    .filter(([type, from]) => from <= year && countryHas(tables, country, 'helicopter', type))
    .map(([type]) => type);
}

/** The same for a ship of the mission. */
export const rescueTypesFor = (state, tables, unitId) =>
  rescueTypes(tables, groupOfUnit(state, unitId)?.country, Number(clock(state).date.slice(0, 4)));

/** The id of the group that guards a ship, or null. */
export function rescueOf(state, unitId) {
  const { groups } = indexOf(state.docs.mission.root);
  const found = Object.entries(state.meta.groups).find(([id, { rescueOf: ship }]) => ship === unitId && groups.has(Number(id)));
  return found ? Number(found[0]) : null;
}

/**
 * The stations beside one point of the ship: one for the heading that comes and one for the heading that goes. Halfway between the two, the
 * station of a corner stood 200 m off the beam, and drew the whole leg to it.
 */
function stationsAt(place, came, goes) {
  const [first, second] = [came, goes].map((headingDeg) => offset(place, headingDeg, STATION.aheadM, STATION.rightM));
  return distance(first, second) < SAME_PLACE_M ? [first] : [first, second];
}

/**
 * Where the helicopter goes, as points for `waypoint`, and what it does at the end.
 * @returns {{ points: { pos: object, etaS?: number, speedKmh?: number }[], backTo: number | null }}  `backTo`: the ship goes round, and
 *   the helicopter comes back to this point of its own route
 */
export function rescueWay(state, unitId) {
  const ship = groupOfUnit(state, unitId),
    unit = ship.units.find(({ id }) => id === unitId),
    [first] = ship.units;
  const route = ship.route
    .map((point) => ({ ...point, x: point.x + unit.x - first.x, y: point.y + unit.y - first.y }))
    .filter((point, i, all) => !i || distance(point, all[i - 1]) >= SAME_PLACE_M);
  if (route.length < 2) {
    const beside = offset(unit, unit.headingDeg, 0, CIRCLE.rightM);
    return { points: [{ pos: beside, speedKmh: CIRCLE.speedKmh }], backTo: null };
  }
  const last = entriesOf(pointsOf(findGroup(state, ship.id).table).at(-1)).find((entry) => jobOf(entry, 'ship') === 'switchWaypoint'),
    round = last && route.length === ship.route.length ? get(last, 'params', 'action', 'params', 'nWaypointIndx') : null;
  const legs = route.slice(1).map((place, i) => headingTo(route[i], place)),
    closing = round ? headingTo(route.at(-1), route[round - 1]) : null;
  const points = [],
    firstOf = [];
  route.forEach((point, i) => {
    const goes = legs[i] ?? closing ?? legs[i - 1],
      came = legs[i - 1] ?? goes,
      places = stationsAt(point, came, goes),
      speedKmh = (i ? point : route[1]).speedKmh;
    // the first at the hour of the ship, which keeps the leg that ends there true; the second as soon as a helicopter can get there
    const crossS = places.length > 1 ? distance(...places) / (CROSS_KMH / KMH) : 0;
    firstOf.push(points.length);
    places.forEach((pos, n) => {
      // on a round, the hours hold once only
      const isTimed = !round && i > 0;
      points.push({ pos, ...(isTimed ? { etaS: Math.round(point.etaS + n * crossS) } : { speedKmh }) });
    });
  });
  if (!round) {
    points.push({ pos: offset(route.at(-1), legs.at(-1), 0, CIRCLE.rightM), speedKmh: CIRCLE.speedKmh });
    return { points, backTo: null };
  }
  const home = route[round - 1],
    [again] = stationsAt(home, closing, closing);
  points.push({ pos: again, speedKmh: home.speedKmh || route[1].speedKmh });
  // back to where it leaves that point, on the heading of the leg that follows
  return { points, backTo: (firstOf[round] ?? points.length - 1) };
}

/**
 * What the helicopter of a ship really does, for whoever tells it.
 * @returns {{ way: 'beside' | 'circles' | 'own', isOnDeck: boolean } | null}  `circles`: the ship has stopped, and it turns further away;
 *   `own`: somebody gave it another route; null without a helicopter
 */
export function rescueDoes(state, unitId) {
  const id = rescueOf(state, unitId);
  if (id === null) return null;
  const { route } = groupById(state, id),
    isOnDeck = route[0].padUnitId === unitId,
    { points } = rescueWay(state, unitId),
    flown = isParked(findGroup(state, id).table) ? route.slice(1) : route;
  const isStation = flown.length === points.length && points.every(({ pos }, i) => distance(pos, flown[i]) < ON_STATION_M);
  return { way: !isStation ? 'own' : points.length > 1 ? 'beside' : 'circles', isOnDeck };
}

const listed = (deed) => ({ id: 'ComboTask', params: { tasks: { 1: { number: 1, auto: false, enabled: true, ...deed } } } });
const circle = {
  id: 'Orbit',
  params: { pattern: 'Circle', altitude: RESCUE_ALT_M, speed: CIRCLE.speedKmh / KMH, altitudeEdited: true, speedEdited: true },
};

/**
 * The state with the helicopter back beside its ship, on a route made from that of the ship. One that somebody put on the deck, or on an
 * airfield, starts from there and comes to its station.
 */
export function withStation(ctx, state, groupId, unitId) {
  const placement = findGroup(state, groupId),
    { points: way, backTo } = rescueWay(state, unitId),
    startS = groupOfUnit(state, unitId).route[0].etaS;
  const at = { ...ctx, state },
    onGround = isParked(placement.table) ? [pointsOf(placement.table)[0]] : [],
    made = way.map(({ pos, ...rest }) => waypoint(at, placement, { pos, altM: RESCUE_ALT_M, altRef: 'MSL', ...rest }));
  const before = onGround.length;
  const goesBack = backTo && command('SwitchWaypoint', { goToWaypointIndex: backTo + before, fromWaypointIndex: way.length + before }),
    end = setIn(made.at(-1), ['task'], listed(goesBack || circle));
  if (before) {
    const { table } = putRoute(at, placement, [...onGround, ...made.slice(0, -1), end]);
    return saveGroup(state, placement, table);
  }
  const fields = Object.fromEntries(['x', 'y', 'alt', 'alt_type', 'speed'].map((field) => [field, get(made[0], field)])),
    first = assign(pointsOf(placement.table)[0], { ...fields, ETA: startS, ETA_locked: true, speed_locked: true }),
    start = made.length > 1 ? first : assign(first, { task: get(end, 'task') });
  const { x, y, alt, alt_type, speed } = fields,
    placed = mapUnits(placement.table, () => ({ x, y, alt, alt_type, speed }));
  const points = made.length > 1 ? [start, ...made.slice(1, -1), end] : [start];
  return saveGroup(state, placement, putRoute(at, { table: placed, category: 'helicopter' }, points).table);
}

/** Forgets the ship that a helicopter guarded: it keeps its route, and is a flight like any other. */
export function withoutStation(state, groupId) {
  return withGroupMeta(state, groupId, { rescueOf: undefined });
}

/**
 * The state where the helicopters follow the ships that changed, and go to their station from where somebody makes them start. The one of
 * a ship that went away stays, as a flight like any other.
 * @returns {{ state: object, followed: { kind: 'group', id: number }[] }}
 */
export function followRescues(ctx, before, after) {
  const guards = Object.entries(after.meta.groups).filter(([, notes]) => notes.rescueOf);
  if (!guards.length || before.docs.mission.root === after.docs.mission.root) return { state: after, followed: [] };
  const { groups, units } = indexOf(after.docs.mission.root),
    changed = new Set(shipsThatChanged(before, after).map(({ id }) => id)),
    was = indexOf(before.docs.mission.root).groups,
    startsElsewhere = (id) => was.has(id) && isParked(was.get(id).table) !== isParked(groups.get(id).table),
    followed = [];
  let state = after;
  for (const [key, { rescueOf: unitId }] of guards) {
    const id = Number(key),
      ship = units.get(unitId);
    if (!groups.has(id)) continue;
    if (!ship) state = withoutStation(state, id);
    else if (changed.has(ship.id) || startsElsewhere(id)) state = withStation(ctx, state, id, unitId);
    else continue;
    followed.push({ kind: 'group', id });
  }
  return { state, followed };
}

/** Does this group guard a ship? */
export const isRescue = (group) => Boolean(group.meta?.rescueOf);

/** The helicopters that guard one of these ships, but for those that somebody locked: they go away with it. */
export const guardsOf = (state, unitIds) => groups(state).filter(({ meta }) => unitIds.includes(meta?.rescueOf) && !meta.locked);
