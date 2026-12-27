/**
 * When the objective moves, the flights that were going to it go on going to it: the points that were aimed at it move as much, in the same
 * operation, so one step of undo puts everything back.
 */
import { assign } from './lua.js';
import { asUntouched, findGroup, saveGroup } from './edit.js';
import { distance, headingTo } from './geo.js';
import { isAircraft, placeOf } from './kinds.js';
import { AIMED_WITHIN_M } from './limits.js';
import { objectivePlace } from './player-checks.js';
import { pointsOf, putRoute } from './route.js';
import { withMeta } from './state.js';
import { groups } from './views.js';
import { Refusal } from './refusal.js';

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
    const isAimed = point.airbaseId === null && (distance(point, place) < AIMED_WITHIN_M || (named && point.name === NAME));
    return index > 0 && isAimed ? [index] : [];
  });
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

function moveFlight(ctx, state, flight, indexes, by) {
  const placement = findGroup(state, flight.id),
    points = pointsOf(placement.table).map((point, i) => {
      const { x, y } = placeOf(point);
      return indexes.includes(i) ? assign(point, { x: x + by.x, y: y + by.y }) : point;
    });
  const { table } = putRoute({ ...ctx, state }, placement, points),
    saved = saveGroup(state, placement, table);
  // a route of the generator stays its own
  return isDrawn(flight, state) ? withNotes(asUntouched(state, saved), flight.id, indexes, by) : saved;
}

/**
 * The state where the flights follow the objective from where it was in `before`. One that is locked stays, and so does one that could no
 * longer keep an hour that was fixed: the check `OBJECTIVE_OFF_ROUTE` says so.
 * @param {{ terrain: object | null, tables: object }} ctx
 * @param {object} before  the state before the objective moved
 * @param {object} after  the same, where it has
 * @param {Set<number>} moved  the groups that moved with it
 * @returns {{ state: object, followed: { groupId: number, name: string, indexes: number[], byBearingDeg: number, byDistanceM: number }[] }}
 */
export function followObjective(ctx, before, after, moved = new Set()) {
  const [from, to] = [objectivePlace(before), objectivePlace(after)],
    followed = [];
  if (!from || !to || (from.x === to.x && from.y === to.y)) return { state: after, followed };
  const by = { x: to.x - from.x, y: to.y - from.y },
    objective = groups(after).find(({ id }) => id === after.meta.objective.group);
  const flights = groups(after).filter(
    ({ id, side, category, meta }) => isAircraft(category) && side !== objective?.side && !moved.has(id) && !meta?.locked,
  );
  let state = after;
  for (const flight of flights) {
    const indexes = aimedAt(before, flight, from);
    if (!indexes.length) continue;
    try {
      state = moveFlight(ctx, state, flight, indexes, by);
      const how = { byBearingDeg: headingTo(from, to), byDistanceM: distance(from, to) };
      followed.push({ groupId: flight.id, name: flight.name, indexes, ...how });
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
    }
  }
  return { state, followed };
}
