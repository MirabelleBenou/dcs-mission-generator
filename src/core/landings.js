/** When a pad moves, the flights that come down on it go on coming down on it, in the same operation. */
import { assign, get } from './lua.js';
import { findGroup, saveGroup } from './edit.js';
import { distance } from './geo.js';
import { isAircraft } from './kinds.js';
import { pointsOf, putRoute } from './route.js';
import { groupById, groups } from './views.js';
import { indexOf } from './walk.js';

const SAME_PLACE_M = 1;

/** The pads among the groups that changed, by the id of their unit. It is asked after every operation: the statics alone are read. */
function padsOf(state, changed) {
  const { groups: all } = indexOf(state.docs.mission.root),
    statics = changed.filter(({ kind, id }) => kind === 'group' && all.get(id)?.category === 'static');
  const units = statics.flatMap(({ id }) => groupById(state, id).units);
  return new Map(units.filter(({ kind }) => kind === 'Heliports').map((unit) => [unit.id, unit]));
}

/**
 * The state where every route that ends on a pad, or stops there, still does. Refused: UNREACHABLE_TIME, when the pad goes too far for an
 * hour that was fixed.
 * @param {{ terrain: object | null, tables: object }} ctx
 * @param {object} state  after the operation
 * @param {{ kind: string, id: number }[] | null} changed  what it changed, null for a whole new mission
 * @returns {{ state: object, landing: { kind: 'group', id: number }[] }}  the flights whose route was changed
 */
export function followPads(ctx, state, changed) {
  const pads = padsOf(state, changed ?? []);
  if (!pads.size) return { state, landing: [] };
  const isOff = (point) => pads.has(point.padUnitId) && distance(point, pads.get(point.padUnitId)) >= SAME_PLACE_M;
  const flights = groups(state).filter((group) => isAircraft(group.category) && group.route.slice(1).some(isOff));
  let next = state;
  for (const { id } of flights) {
    const placement = findGroup(next, id);
    const points = pointsOf(placement.table).map((point, i) => {
      const pad = i > 0 && pads.get(get(point, 'helipadId'));
      return pad ? assign(point, { x: pad.x, y: pad.y }) : point;
    });
    next = saveGroup(next, placement, putRoute({ ...ctx, state: next }, placement, points).table);
  }
  return { state: next, landing: flights.map(({ id }) => ({ kind: 'group', id })) };
}
