/** Moving things. */
import { assign, get, list, relist, setIn } from '../lua.js';
import { offset } from '../geo.js';
import { findGroup, findUnit, findZone, mapUnits, putZone, saveGroup } from '../edit.js';
import { isParked, pointsOf, putRoute, shiftGroup } from '../route.js';
import { requireGround, requireInside } from '../ground.js';
import { withGroupMeta, withMeta } from '../state.js';
import { followObjective } from '../follow.js';
import { indexOf, memo } from '../walk.js';
import { ON_ROAD, placeOf } from '../kinds.js';
import { Refusal } from '../refusal.js';
import { DEGREES, METRES, POINT, REFUSALS, defineOp, fields, refs } from './define.js';
import { resolveRefs } from './refs.js';

export const MOVABLE = ['group', 'unit', 'zone', 'target'];
const added = (point, by) => ({ x: point.x + by.x, y: point.y + by.y });

/** Where a thing is: a group is where its first unit is. */
export function anchorOf(state, { kind, id }) {
  if (kind === 'group') return placeOf(get(findGroup(state, id).table, 'units', 1) ?? findGroup(state, id).table);
  if (kind === 'unit') return placeOf(unitIn(findUnit(state, id).table, id));
  return kind === 'zone' ? placeOf(findZone(state, id)) : state.meta.targets.find((target) => target.id === id);
}

export function unitIn(table, id) {
  return list(get(table, 'units')).find((unit) => get(unit, 'unitId') === id);
}

/** The groups of a piece that stand on a unit: on the deck of a ship, or on a pad. */
const carriedIn = memo((piece) =>
  piece.all
    .map(({ id, table }) => ({ id, table, on: get(pointsOf(table)[0], 'linkUnit') ?? get(pointsOf(table)[0], 'helipadId') }))
    .filter(({ on }) => on !== undefined),
);

/** Refuses to move what is tied: a flight on its stand, a ship or a pad that others stand on, a static that stands on a ship. */
function requireFree(state, { table, category }, ref) {
  if (category === 'static' && get(pointsOf(table)[0], 'linkUnit') !== undefined)
    throw new Refusal('KEPT_AS_IS', { ...ref, why: 'linked' });
  if (category !== 'static' && isParked(table)) throw new Refusal('PARKED', ref);
  const units = new Set(list(get(table, 'units')).map((unit) => get(unit, 'unitId')));
  const carried = indexOf(state.docs.mission.root)
    .pieces.flatMap(carriedIn)
    .filter((other) => other.table !== table && units.has(other.on));
  if (carried.length) throw new Refusal('CARRIES_OBJECTS', { ...ref, groups: carried.map(({ id }) => id) });
}

/** Refuses a group with a unit where it cannot stand. */
export function requireStands(ctx, table, category) {
  const kind = get(table, 'units', 1, 'category'),
    road = get(pointsOf(table)[0], 'action') === ON_ROAD;
  for (const unit of list(get(table, 'units'))) {
    const how = { road, aircraft: kind === 'Planes' || kind === 'Helicopters' };
    requireGround(ctx.terrain, category, placeOf(unit), how, { unitId: get(unit, 'unitId'), type: get(unit, 'type') });
  }
}

/** A static has one point and no hours: it is moved as it stands. */
function moveStatic(ctx, { table, category }, by) {
  const moved = (t) => assign(t, added(placeOf(t), by));
  const next = setIn(setIn(moved(table), ['units', 1], moved(get(table, 'units', 1))), ['route', 'points', 1], moved(pointsOf(table)[0]));
  requireStands(ctx, next, category);
  return { table: next, legs: [] };
}

/** Moves a group: its route goes along, or only its start does (`keep`). */
export function moveGroup(ctx, state, ref, by, route) {
  const placement = findGroup(state, ref.id),
    { table, category } = placement;
  requireFree(state, placement, ref);
  if (category === 'static') return saved(state, placement, moveStatic(ctx, placement, by));
  const [start, ...rest] = pointsOf(table),
    shift = (t) => assign(t, added(placeOf(t), by));
  const result =
    route === 'keep' && rest.length
      ? putRoute(ctx, { table: mapUnits(table, (unit) => added(placeOf(unit), by)), category }, [shift(start), ...rest])
      : shiftGroup(ctx, placement, by);
  requireStands(ctx, result.table, category);
  return saved(state, placement, result);
}

function saved(state, placement, { table, legs }) {
  return { state: saveGroup(state, placement, table), legs };
}

/** One unit moves alone. The first one is the start of the group, so its route starts there. */
function moveUnit(ctx, state, ref, by) {
  const placement = findUnit(state, ref.id),
    { table, category } = placement,
    unit = unitIn(table, ref.id);
  if (category === 'static') return moveGroup(ctx, state, { kind: 'group', id: get(table, 'groupId') }, by);
  requireFree(state, placement, ref);
  const moved = assign(unit, added(placeOf(unit), by)),
    road = get(pointsOf(table)[0], 'action') === ON_ROAD;
  requireGround(ctx.terrain, category, placeOf(moved), { road }, { unitId: ref.id, type: get(unit, 'type') });
  const next = mapUnits(table, (u) => (u === unit ? placeOf(moved) : null));
  const loose = outOfFormation(state, get(table, 'groupId'));
  if (get(table, 'units', 1) !== unit) return saved(loose, placement, { table: next, legs: [] });
  const [start, ...rest] = pointsOf(table);
  return saved(loose, placement, putRoute(ctx, { table: next, category }, [assign(start, placeOf(moved)), ...rest]));
}

/** A unit that was moved by hand stays there: the group no longer has a layout that the next change would put back. */
function outOfFormation(state, groupId) {
  return state.meta.groups[groupId]?.formation ? withGroupMeta(state, groupId, { formation: null, spacingM: null }) : state;
}

function moveZone(ctx, state, { id }, by) {
  const zone = findZone(state, id),
    corners = get(zone, 'verticies'),
    shift = (t) => assign(t, added(placeOf(t), by));
  requireInside(ctx.terrain, placeOf(shift(zone)));
  const moved = corners ? setIn(shift(zone), ['verticies'], relist(corners, list(corners).map(shift))) : shift(zone);
  return { state: putZone(state, zone, moved), legs: [] };
}

/** The zone around a target of the map goes with it. */
function moveTarget(ctx, state, { id }, by) {
  const target = state.meta.targets.find((t) => t.id === id),
    place = added(target, by);
  requireInside(ctx.terrain, place);
  const next = withMeta(state, { targets: state.meta.targets.map((t) => (t === target ? { ...t, ...place } : t)) });
  return target.zoneId ? moveZone(ctx, next, { id: target.zoneId }, by) : { state: next, legs: [] };
}

function shiftOf(state, first, { to, byBearingDeg, byDistanceM }) {
  const relative = byBearingDeg !== undefined && byDistanceM !== undefined;
  if ((to === undefined) !== relative || (!relative && (byBearingDeg !== undefined || byDistanceM !== undefined))) {
    throw new Refusal('NEED_ONE_TARGET', { allowed: ['to', 'byBearingDeg + byDistanceM'] });
  }
  const from = anchorOf(state, first),
    end = to ?? offset(from, byBearingDeg, byDistanceM);
  return { x: end.x - from.x, y: end.y - from.y };
}

/** What an operation that may move the objective says of the flights that follow it. */
export const FOLLOWED =
  'the flights whose points moved with the objective: `[{ groupId, name, indexes, byBearingDeg, byDistanceM }]`, `indexes` in their route';

export const moveObjects = defineOp({
  name: 'move_objects',
  touches: true,
  summary: 'Moves groups, units, zones and targets together. The flights that were going to the objective follow it.',
  input: fields({
    refs: refs(MOVABLE),
    'to?': POINT,
    'byBearingDeg?': DEGREES,
    'byDistanceM?': METRES,
    'route?': { enum: ['shift', 'keep'] },
  }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.badGround,
    REFUSALS.outside,
    REFUSALS.parked,
    REFUSALS.noTime,
    { code: 'NEED_ONE_TARGET', when: 'give `to`, the new place of the first, or a bearing and a distance' },
    { code: 'CARRIES_OBJECTS', when: 'other groups stand on this ship or this pad' },
    { code: 'KEPT_AS_IS', when: 'a zone or a static that follows a unit' },
  ],
  returns: { moved: 'the refs that moved', roadLegs: 'by group id, the legs of its route', followed: FOLLOWED },
  run(ctx, { refs: wanted, route = 'shift', ...where }) {
    const found = resolveRefs(ctx.state, wanted),
      by = shiftOf(ctx.state, found[0], where);
    const roadLegs = {};
    let { state } = ctx;
    for (const ref of found) {
      const step =
        ref.kind === 'group'
          ? moveGroup(ctx, state, ref, by, route)
          : ref.kind === 'unit'
            ? moveUnit(ctx, state, ref, by)
            : ref.kind === 'zone'
              ? moveZone(ctx, state, ref, by)
              : moveTarget(ctx, state, ref, by);
      state = step.state;
      if (step.legs.length) roadLegs[ref.kind === 'unit' ? get(findUnit(state, ref.id).table, 'groupId') : ref.id] = step.legs;
    }
    const { objective } = ctx.state.meta,
      isObjective = ({ kind, id }) => id === objective?.[kind],
      groupIds = new Set(found.filter(({ kind }) => kind === 'group').map(({ id }) => id));
    const { state: next, followed } = found.some(isObjective) ? followObjective(ctx, ctx.state, state, groupIds) : { state, followed: [] };
    const flights = followed.map(({ groupId }) => ({ kind: 'group', id: groupId }));
    return { state: next, changed: [...found, ...flights], moved: found, roadLegs, followed };
  },
});
