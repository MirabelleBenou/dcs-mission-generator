/** Moving things. */
import { assign, get, list, relist, setIn } from '../lua.js';
import { offset } from '../geo.js';
import { findGroup, findUnit, findZone, mapUnits, putZone, saveGroup } from '../edit.js';
import { comesBack, isParked, pointsOf, putRoute, shiftGroup } from '../route.js';
import { staysLike } from '../fitness.js';
import { forSearch, requireGround, requireInside } from '../ground.js';
import { hullOf, requireApart, requireHull } from '../hulls.js';
import { requireHeld, siteKey } from '../locks.js';
import { withGroupMeta, withMeta } from '../state.js';
import { indexOf, memo } from '../walk.js';
import { ON_ROAD, isAircraft, placeOf } from '../kinds.js';
import { Refusal } from '../refusal.js';
import { DEGREES, FOLLOWED, METRES, POINT, REFUSALS, YES_NO, defineOp, fields, refs } from './define.js';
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

const RINGS_M = [50, 100, 200, 300, 500];
const WAYS_DEG = [0, 45, 90, 135, 180, 225, 270, 315];
const NO_ROOM = ['BAD_GROUND', 'OUTSIDE_THEATRE'];

/**
 * Puts a group at a place, or at the closest place around that takes it: among many groups there is always one that falls in a wood.
 * By hand, the place that was asked for is taken whenever it may be; around it, one without fault comes first. Refused with the reason of
 * the place that was asked for.
 * @template T
 * @param {object} ctx  of the operation
 * @param {{ x: number, y: number }} by  the shift that was asked for
 * @param {number} nearbyM  how far from it the group may go; 0: there or nowhere
 * @param {(by: { x: number, y: number }, how: object) => T} put  refuses a place that does not do; `how`: the context to do it in
 * @returns {{ put: T, asideM: number }}
 */
export function withRoom(ctx, by, nearbyM, put) {
  const ring = (asideM) => WAYS_DEG.map((way) => ({ shift: offset(by, way, asideM), asideM })),
    around = RINGS_M.filter((far) => far <= nearbyM).flatMap(ring);
  let refusal = null;
  const asked = { shift: by, asideM: 0, how: ctx },
    search = forSearch(ctx),
    sound = search === ctx ? [] : around.map((place) => ({ ...place, how: search }));
  for (const { shift, asideM, how = ctx } of [asked, ...sound, ...around]) {
    try {
      return { put: put(shift, how), asideM };
    } catch (error) {
      if (!(error instanceof Refusal) || !NO_ROOM.includes(error.code)) throw error;
      refusal ??= error;
    }
  }
  throw refusal;
}

/** What an operation on several things says of those that did not do as the others. */
export const LEFT = {
  left:
    'what could not, and stays as it was: `[{ kind, id, code, params }]`, `code` and `params` being those of the refusal; the groups of ' +
    'a site stay together',
};
/** The same, for those that take `nearbyM`. */
export const ROOM = { aside: 'the groups that stand aside, for want of room: `[{ groupId, byDistanceM }]`', ...LEFT };
/** The field that asks for all of them or none. */
export const ALL_OR_NOTHING = { 'allOrNothing?': YES_NO };

/**
 * Does something to each of these things, one after the other. What is refused to one does not stop the others: it is left as it was, and
 * its site with it, for a launcher does not go without its radar. Refused, with the first reason, when none can, or as soon as one cannot
 * if it is all or nothing.
 * @param {object} state
 * @param {{ kind: string, id: number }[]} found
 * @param {{ allOrNothing?: boolean, alone?: boolean }} how  `alone`: each for itself, whatever its site
 * @param {(state: object, ref: { kind: string, id: number }) => { state: object }} step
 * @returns {{ state: object, done: { ref: { kind: string, id: number }, step: object }[],
 *   left: { kind: string, id: number, code: string, params: object }[] }}
 */
export function eachOf(state, found, { allOrNothing = false, alone = false }, step) {
  const siteOf = ({ kind, id }) => (kind === 'group' && !alone ? siteKey(state.meta.groups, id) : `${kind} ${id}`),
    sites = Map.groupBy(found, siteOf),
    done = [],
    left = [];
  let now = state,
    refusal = null;
  for (const refs of sites.values()) {
    const steps = [];
    try {
      for (const ref of refs) {
        const before = steps.at(-1)?.step.state ?? now,
          after = step(before, ref);
        requireHeld(before, after.state);
        steps.push({ ref, step: after });
      }
      now = steps.at(-1).step.state;
      done.push(...steps);
    } catch (error) {
      if (allOrNothing || !(error instanceof Refusal)) throw error;
      refusal ??= error;
      left.push(...refs.map(({ kind, id }) => ({ kind, id, code: error.code, params: error.params })));
    }
  }
  if (!done.length) throw Object.assign(refusal, { left });       // each reason, for who wants more than the first
  return { state: now, done, left };
}

/** The groups of a piece that stand on a unit: on the deck of a ship, or on a pad. */
const carriedIn = memo((piece) =>
  piece.all
    .map((group) => ({ ...group, start: pointsOf(group.table)[0] }))
    .map(({ id, table, category, start }) => ({ id, table, category, on: get(start, 'linkUnit') ?? get(start, 'helipadId') }))
    .filter(({ on }) => on !== undefined),
);

/** What goes with a ship that moves (`followShips`): the flights and the statics of its deck. */
const goesWithShip = (group) => group.category === 'static' || isAircraft(group.category);

/** Refuses to move what is tied: a flight on its stand, a pad that others stand on, a static that stands on a ship. */
function requireFree(state, { table, category }, ref) {
  if (category === 'static' && get(pointsOf(table)[0], 'linkUnit') !== undefined)
    throw new Refusal('KEPT_AS_IS', { ...ref, why: 'linked' });
  if (category !== 'static' && isParked(table)) throw new Refusal('PARKED', ref);
  const units = new Set(list(get(table, 'units')).map((unit) => get(unit, 'unitId')));
  const carried = indexOf(state.docs.mission.root)
    .pieces.flatMap(carriedIn)
    .filter((other) => other.table !== table && units.has(other.on) && !(category === 'ship' && goesWithShip(other)));
  if (carried.length) throw new Refusal('CARRIES_OBJECTS', { ...ref, groups: carried.map(({ id }) => id) });
}

/** Refuses a group with a unit where it cannot stand. */
export function requireStands(ctx, table, category) {
  if (category === 'ship') return requireAfloat(ctx, table);
  const kind = get(table, 'units', 1, 'category'),
    road = get(pointsOf(table)[0], 'action') === ON_ROAD;
  for (const unit of list(get(table, 'units'))) {
    const how = { road, ...staysLike(kind), anyGround: ctx.anyGround };
    requireGround(ctx.terrain, category, placeOf(unit), how, { unitId: get(unit, 'unitId'), type: get(unit, 'type') });
  }
}

/** The same for ships: each hull in the water, and none against another. A ship that our tables do not know is a point. */
function requireAfloat(ctx, table) {
  const units = list(get(table, 'units'));
  for (const unit of units) requireHull(ctx, hullOf(unit), { unitId: get(unit, 'unitId') });
  requireApart(ctx.tables, units.map(hullOf));
}

/** A static has one point and no hours: it is moved as it stands. */
function moveStatic(ctx, { table, category }, by) {
  const moved = (t) => assign(t, added(placeOf(t), by));
  const next = setIn(setIn(moved(table), ['units', 1], moved(get(table, 'units', 1))), ['route', 'points', 1], moved(pointsOf(table)[0]));
  requireStands(ctx, next, category);
  return { table: next, legs: [] };
}

/** What becomes of the route of a group that is moved or turned: see `route` in the operations. */
export const LOOP =
  'with `loop`, only that of a patrol of the draw, or of a ground group or a ship that comes back to its start, goes along, and its ' +
  'points go back on the roads that they follow';

/** The name of a patrol among the groups of a draw. Its `role` would not do: a convoy has the same one. */
const PATROL_SLOT = /^patrol\d*$/;

/** Is the route of this group one thing with it? Never that of an aircraft, whose points are aimed at something. */
export function goesRound(state, { table, category }) {
  const { slot = '' } = state.meta.groups[get(table, 'groupId')] ?? {};
  return !isAircraft(category) && (PATROL_SLOT.test(slot) || comesBack(table));
}

/** Moves a group: its route goes along (`shift`), or only its start does (`keep`), or as its route says (`loop`). */
export function moveGroup(ctx, state, ref, by, route) {
  const placement = findGroup(state, ref.id),
    { table, category } = placement;
  requireFree(state, placement, ref);
  if (category === 'static') return saved(state, placement, moveStatic(ctx, placement, by));
  const [start, ...rest] = pointsOf(table),
    shift = (t) => assign(t, added(placeOf(t), by));
  const result =
    rest.length && (route === 'keep' || (route === 'loop' && !goesRound(state, placement)))
      // the route stays: a group of ships turns with its first leg, which now leaves from elsewhere
      ? putRoute(ctx, { table: mapUnits(table, (unit) => added(placeOf(unit), by)), category }, [shift(start), ...rest], { swing: true })
      : shiftGroup(ctx, placement, by, { toRoads: route === 'loop' });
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
  const next = mapUnits(table, (u) => (u === unit ? placeOf(moved) : null));
  if (category === 'ship') requireAfloat(ctx, next);
  else {
    const how = { road, anyGround: ctx.anyGround };
    requireGround(ctx.terrain, category, placeOf(moved), how, { unitId: ref.id, type: get(unit, 'type') });
  }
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

export const moveObjects = defineOp({
  name: 'move_objects',
  touches: true,
  summary:
    'Moves groups, units, zones and targets together. The route of a group goes along; with `keep`, only its start does; ' +
    `${LOOP}. The flights that were going to the objective follow it. With \`nearbyM\`, a group ` +
    'that cannot stand where it falls goes to the closest place that takes it. Of several, what cannot go stays, and is said.',
  input: fields({
    refs: refs(MOVABLE),
    'to?': POINT,
    'byBearingDeg?': DEGREES,
    'byDistanceM?': METRES,
    'route?': { enum: ['shift', 'keep', 'loop'] },
    'nearbyM?': METRES,
    ...ALL_OR_NOTHING,
  }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.badGround,
    REFUSALS.outside,
    REFUSALS.parked,
    REFUSALS.noTime,
    { code: 'NEED_ONE_TARGET', when: 'give `to`, the new place of the first, or a bearing and a distance' },
    { code: 'CARRIES_OBJECTS', when: 'other groups stand on this pad, or ground groups on this ship' },
    { code: 'TOO_TIGHT', when: 'two ships could touch as they turn' },
    { code: 'KEPT_AS_IS', when: 'a zone or a static that follows a unit' },
  ],
  returns: { moved: 'the refs that moved', roadLegs: 'by group id, the legs of its route', followed: FOLLOWED, ...ROOM },
  run(ctx, { refs: wanted, route = 'shift', nearbyM = 0, allOrNothing, ...where }) {
    const found = resolveRefs(ctx.state, wanted),
      by = shiftOf(ctx.state, found[0], where);
    const roadLegs = {},
      aside = [];
    const moves = { group: (how, state, ref, shift) => moveGroup(how, state, ref, shift, route) };
    Object.assign(moves, { unit: moveUnit, zone: moveZone, target: moveTarget });
    const { state, done, left } = eachOf(ctx.state, found, { allOrNothing }, (now, ref) => {
      const near = ref.kind === 'group' ? nearbyM : 0;
      const { put, asideM } = withRoom(ctx, by, near, (shift, how) => moves[ref.kind](how, now, ref, shift));
      return { ...put, asideM };
    });
    for (const { ref, step } of done) {
      if (step.asideM) aside.push({ groupId: ref.id, byDistanceM: step.asideM });
      if (step.legs.length) roadLegs[ref.kind === 'unit' ? get(findUnit(state, ref.id).table, 'groupId') : ref.id] = step.legs;
    }
    const moved = done.map(({ ref }) => ref);
    return { state, changed: moved, moved, roadLegs, aside, left };
  },
});
