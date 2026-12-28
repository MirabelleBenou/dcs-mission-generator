/**
 * When the objective moves, the flights that were going to it go on going to it: the points that were aimed at it move as much, and so do
 * the places that their tasks aim at, in the same operation, so one step of undo puts everything back. `runOperation` asks it of every
 * operation: none has to think of it. One that drives is met on its way: a flight follows the place where it meets it, not the start of
 * the column.
 */
import { assign, get, relist, setIn } from './lua.js';
import { asUntouched, findGroup, saveGroup } from './edit.js';
import { ENTRIES, deedOf, entriesOf, withParams } from './entries.js';
import { distance, headingTo } from './geo.js';
import { isAircraft, placeOf } from './kinds.js';
import { AIMED_WITHIN_M } from './limits.js';
import { heldGroups } from './locks.js';
import { STRIKES, meetingMoved, meetingPlace } from './player-checks.js';
import { pointsOf, putRoute } from './route.js';
import { withMeta } from './state.js';
import { roleOf } from './tasks.js';
import { groupById, groupOfUnit, groups } from './views.js';
import { indexOf } from './walk.js';
import { Refusal } from './refusal.js';

const SAME_PLACE_M = 1;
const NAME = 'OBJ'; // that of the point of attack in the routes of the generator

/** The routes that the generator wrote for flights that were there: it knows them again by these notes. */
const writtenRoutes = ({ meta }) => {
  const routes = meta.generator?.summary?.routes;
  return Array.isArray(routes) ? routes.filter((route) => route && Array.isArray(route.points)) : [];
};

const isDrawn = ({ id, meta }, state) => meta?.source === 'generated' || writtenRoutes(state).some(({ groupId }) => groupId === id);

/** The places in a route of the points that are aimed at the objective: there, or called so by the generator. */
function aimedAt(state, flight, place) {
  const named = isDrawn(flight, state);
  return flight.route.flatMap((point, index) => {
    const isAimed =
      point.airbaseId === null && point.padUnitId === null && (distance(point, place) < AIMED_WITHIN_M || (named && point.name === NAME));
    return index > 0 && isAimed ? [index] : [];
  });
}

/** The tasks that say a place: where to bomb, to look for targets, to fire, to put troops down. */
const AT_A_PLACE = ['Bombing', 'AttackMapObject', 'EngageTargetsInZone', 'FireAtPoint', 'Land', 'Disembarking'];

const isAimedAt = (place) => (entry) => {
  const { id, params } = deedOf(entry);
  return AT_A_PLACE.includes(id) && distance(placeOf(params), place) < AIMED_WITHIN_M;
};

/** How many tasks of a group say the place of the objective. */
const tasksAimedAt = (table, place) => pointsOf(table).flatMap((point) => entriesOf(point).filter(isAimedAt(place))).length;

/** The point with the tasks that were aimed at a place aimed at where it is now. */
function withAim(point, place, by) {
  const isAimed = isAimedAt(place),
    entries = entriesOf(point);
  if (!entries.some(isAimed)) return point;
  const moved = entries.map((entry) => {
    if (!isAimed(entry)) return entry;
    const { x, y } = placeOf(deedOf(entry).params);
    return withParams(entry, { x: x + by.x, y: y + by.y });
  });
  return setIn(point, ENTRIES, relist(get(point, ...ENTRIES), moved));
}

/** The notes of the generator with these points moved: the route is still its own, and the next draw may write another. */
function withNotes(state, groupId, indexes, by) {
  const routes = writtenRoutes(state),
    moved = (point, i) => (indexes.includes(i + 1) ? { ...point, x: point.x + by.x, y: point.y + by.y } : point);
  if (!routes.some((route) => route.groupId === groupId)) return state;
  const { generator } = state.meta,
    next = routes.map((route) => (route.groupId === groupId ? { ...route, points: route.points.map(moved) } : route));
  return withMeta(state, { generator: { ...generator, summary: { ...generator.summary, routes: next } } });
}

function moveFlight(ctx, state, flight, { indexes, from, by }) {
  const placement = findGroup(state, flight.id),
    points = pointsOf(placement.table).map((point, i) => {
      const { x, y } = placeOf(point),
        aimed = withAim(point, from, by);
      return indexes.includes(i) ? assign(aimed, { x: x + by.x, y: y + by.y }) : aimed;
    });
  const { table } = putRoute({ ...ctx, state }, placement, points),
    saved = saveGroup(state, placement, table);
  // a route of the generator stays its own
  return isDrawn(flight, state) ? withNotes(asUntouched(state, saved), flight.id, indexes, by) : saved;
}

/**
 * Is a flight on a side that attacks the objective? A group has a side, and the others attack it. A target of the map has none: they are
 * those of the players who strike it, else of whoever strikes it, else of the players who go there. An enemy patrol only flies over it.
 */
function attacks(state, place) {
  const { group } = state.meta.objective;
  if (group) {
    const { side } = groupById(state, group);
    return (flight) => flight.side !== side;
  }
  const there = groups(state).filter((flight) => isAircraft(flight.category) && aimedAt(state, flight, place).length),
    strike = there.filter(({ task }) => STRIKES.includes(roleOf(task))),
    flown = (flights) => flights.filter(({ players }) => players > 0);
  const sides = new Set(([flown(strike), strike, flown(there)].find(({ length }) => length) ?? []).map(({ side }) => side));
  return ({ side }) => sides.has(side);
}

/** The objective, as it stands: the same object as long as neither its place nor its way changes. */
const standing = (state) => {
  const { group, target } = state.meta.objective ?? {};
  return group ? groupById(state, group) : state.meta.targets.find(({ id }) => id === target);
};

/** The groups that an operation changed itself: those that moved with the objective do not follow it as well. */
const changedBy = (state, refs) =>
  new Set(refs.flatMap(({ kind, id }) => (kind === 'group' ? [id] : kind === 'unit' ? [groupOfUnit(state, id)?.id] : [])));

/**
 * The state where the flights follow the objective from where it was in `before`. One that is locked stays, and so does one that could no
 * longer keep an hour that was fixed: the check `OBJECTIVE_OFF_ROUTE` says so when it is far. Another objective is not one that moved.
 * @param {{ terrain: object | null, tables: object }} ctx
 * @param {object} before  the state before the operation
 * @param {object} after  the state that it gives
 * @param {{ kind: string, id: number }[]} changed  what it changed
 * @returns {{ state: object, followed: { groupId: number, name: string, indexes: number[], tasks: number, byBearingDeg: number,
 *   byDistanceM: number }[] }}  `tasks`: how many of its tasks aim at the new place
 */
export function followObjective(ctx, before, after, changed) {
  const followed = [],
    [was, is] = [before, after].map(({ meta }) => JSON.stringify(meta.objective)),
    [old, now] = [before, after].map(standing);
  if (before === after || was !== is || !old || !now || old === now) return { state: after, followed };
  const moved = changedBy(after, changed),
    isOfThem = attacks(before, old),
    held = heldGroups(after),
    { groups: all } = indexOf(after.docs.mission.root);
  let state = after;
  // what moved by itself took its points along, but its tasks still say the former place; guns have only tasks to follow
  for (const flight of groups(after).filter((group) => isOfThem(group) && !held.has(group.id))) {
    const from = meetingPlace(before, flight),
      to = meetingMoved(after, from);
    if (!to || distance(from, to) < SAME_PLACE_M) continue;
    const goes = isAircraft(flight.category) && !moved.has(flight.id),
      indexes = goes ? aimedAt(before, flight, from) : [],
      tasks = tasksAimedAt(all.get(flight.id).table, from);
    if (!indexes.length && !tasks) continue;
    try {
      state = moveFlight(ctx, state, flight, { indexes, from, by: { x: to.x - from.x, y: to.y - from.y } });
      const how = { byBearingDeg: headingTo(from, to), byDistanceM: distance(from, to) };
      followed.push({ groupId: flight.id, name: flight.name, indexes, tasks, ...how });
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
    }
  }
  return { state, followed };
}
