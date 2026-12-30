/** The route of a group, point by point. A point is named by its place in `GroupView.route`: 0 is the start. */
import { assign, get, list } from '../lua.js';
import { findGroup, mapUnits, originOf, saveGroup, touch } from '../edit.js';
import { setText } from '../dictionary.js';
import { LANDS, MARCH_FORMATIONS, NO_BASE, USUAL, isParked, pointFields, pointsOf, putRoute, roadLegs, waypoint } from '../route.js';
import { namesWaypoints } from '../references.js';
import { groupById } from '../views.js';
import { KMH, ON_ROAD, isAircraft, placeOf } from '../kinds.js';
import { Refusal } from '../refusal.js';
import { ID, POINT, REFUSALS, WAYPOINT, WAYPOINT_FIELDS, YES_NO, defineOp, fields } from './define.js';
import { moveGroup } from './place.js';

const ON_ROAD_M = 20; // further than this from a road we know, a point that follows the roads gets a word
const SNAP_M = 2000;
const INDEX = { type: 'integer', minimum: 0 };

const RETURNS = {
  route: 'the points now, as in `GroupView.route`',
  roadLegs: 'by leg: `road` with its path, `unknown` when DCS will look for a road that we do not know, or `offRoad`',
};
const STATIC = { code: 'STATIC_HAS_NO_ROUTE', when: 'a static does not move' };
const FIRST = {
  code: 'FIRST_POINT',
  when: 'the start has no type and no end, and its hour is that of `set_start`: it is moved, or its group is',
};
const LANDING = { code: 'NEED_AIRBASE', when: 'a point that lands, without `airbaseId` nor `padId`' },
  PAD = { code: 'WRONG_PAD', when: 'a plane on a pad, a pad of another side, or something that is not a pad; `why` says which' };
const LONELY = { code: 'FEW_POINTS', when: 'a flight in the air would have nowhere to fly to' };
const COMMON = [REFUSALS.notFound, REFUSALS.water, REFUSALS.noTime, STATIC];
const NEW_POINTS = [...COMMON, REFUSALS.outside, REFUSALS.notForCategory, REFUSALS.speedAndTime, LANDING, PAD];
const BAD_INDEX = { code: 'BAD_VALUE', when: 'no point has this index' };

/** The group whose route changes. Refused: NOT_FOUND, STATIC_HAS_NO_ROUTE. */
function routeOf(state, groupId) {
  const placement = findGroup(state, groupId);
  if (placement.category === 'static') throw new Refusal('STATIC_HAS_NO_ROUTE', { kind: 'group', id: groupId });
  return { placement, points: pointsOf(placement.table) };
}

function requireIndex(index, points) {
  if (index >= points.length) throw new Refusal('BAD_VALUE', { field: 'index', minimum: 0, maximum: points.length - 1 });
}

/** Saves the route, and says what the screen needs to draw it. */
function saveRoute(ctx, { placement, points: before }, points, extra = {}) {
  // a flight that starts in the air needs somewhere to fly to, unless the file had it so
  if (points.length < 2 && before.length > 1 && isAircraft(placement.category) && !isParked(placement.table))
    throw new Refusal('FEW_POINTS', { minimum: 1 });
  const { table, legs } = putRoute(ctx, placement, points),
    groupId = get(table, 'groupId'),
    ref = { kind: 'group', id: groupId };
  const state = saveGroup(ctx.state, placement, table);
  return {
    state,
    changed: [ref],
    route: groupById(state, groupId).route,
    roadLegs: legs,
    warnings: roadWarnings(ctx, points, legs, ref),
    ...extra,
  };
}

/** A column « On Road » that finds no way does not start, and DCS says nothing. */
function roadWarnings({ terrain }, points, legs, ref) {
  if (!terrain) return [];
  const lost = legs
    .filter((leg) => leg.kind === 'unknown')
    .map((leg) => ({ code: 'NO_ROAD_PATH', params: { from: leg.from, to: leg.to }, refs: [ref] }));
  const far = points.flatMap((point, index) => {
    return get(point, 'action') === ON_ROAD && !terrain.roads.nearest(placeOf(point), ON_ROAD_M)
      ? [{ code: 'FAR_FROM_ROAD', params: { index }, refs: [ref] }]
      : [];
  });
  return [...lost, ...far];
}

function tasksOf(point) {
  return list(get(point, 'task', 'params', 'tasks')).map((task) => String(get(task, 'id')));
}

/** A task that sends the group to a point by its number is wrong once the numbers change. */
function numberWarnings(table) {
  return namesWaypoints(table)
    ? [{ code: 'WAYPOINT_NAMED_BY_TASK', params: {}, refs: [{ kind: 'group', id: get(table, 'groupId') }] }]
    : [];
}

/** What a new point takes from the one before it, when it does not say. */
function likeBefore(category, before) {
  const speedKmh = get(before, 'speed') * KMH,
    formation = category === 'vehicle' ? { formation: get(before, 'action') } : {};
  const level =
    isAircraft(category) && get(before, 'alt') > 0
      ? { altM: get(before, 'alt'), altRef: get(before, 'alt_type') === 'RADIO' ? 'AGL' : 'MSL' }
      : {};
  return { ...(speedKmh > 1 && { speedKmh }), ...(MARCH_FORMATIONS.includes(formation.formation) && formation), ...level };
}

function newPointAfter(ctx, group, before, point) {
  const { speedKmh, ...like } = likeBefore(group.category, before);
  return waypoint(ctx, group, { ...like, ...(speedKmh !== undefined && point.etaS === undefined && { speedKmh }), ...point });
}

export const setRoute = defineOp({
  name: 'set_route',
  touches: true,
  summary: 'Gives a group another route. The start is not in it, and stays.',
  input: fields({ groupId: ID, points: { type: 'array', items: WAYPOINT }, 'followRoads?': YES_NO }),
  refuses: [...NEW_POINTS, LONELY, { code: 'NOT_A_GROUND_GROUP', when: '`followRoads` for something that is not on wheels' }],
  returns: { ...RETURNS, removedTasks: 'the tasks of the points that went away' },
  run(ctx, { groupId, points, followRoads }) {
    const found = routeOf(ctx.state, groupId),
      { category } = found.placement,
      [start, ...old] = found.points;
    if (followRoads !== undefined && category !== 'vehicle') throw new Refusal('NOT_A_GROUND_GROUP', { category });
    const march = followRoads === undefined ? {} : { formation: followRoads ? ON_ROAD : 'Off Road' };
    const next = points.map((point) => waypoint(ctx, found.placement, { ...march, ...point })),
      action = march.formation ?? points[0]?.formation;
    const first = category === 'vehicle' && action ? assign(start, { action, type: 'Turning Point' }) : start;
    return saveRoute(ctx, found, [first, ...next], { removedTasks: old.flatMap(tasksOf) });
  },
});

export const addWaypoint = defineOp({
  name: 'add_waypoint',
  touches: true,
  summary: 'Adds a point to a route, at its end or after another.',
  input: fields({ groupId: ID, point: WAYPOINT, 'afterIndex?': INDEX }),
  refuses: [...NEW_POINTS, BAD_INDEX],
  returns: { index: 'the place of the new point', ...RETURNS },
  run(ctx, { groupId, point, afterIndex }) {
    const found = routeOf(ctx.state, groupId),
      { placement, points } = found,
      at = afterIndex ?? points.length - 1;
    requireIndex(at, points);
    // an aircraft on its stand has no speed yet, and the height of its airfield: the point goes on as the one after it
    const like = at === 0 && points[1] && isAircraft(placement.category) && isParked(placement.table) ? points[1] : points[at];
    const result = saveRoute(ctx, found, points.toSpliced(at + 1, 0, newPointAfter(ctx, placement, like, point)), {
      index: at + 1,
    });
    return at + 1 < points.length ? { ...result, warnings: [...result.warnings, ...numberWarnings(placement.table)] } : result;
  },
});

export const moveWaypoint = defineOp({
  name: 'move_waypoint',
  touches: true,
  summary: 'Moves a point; the legs beside it and the hours follow. The start takes its group with it.',
  input: fields({ groupId: ID, index: INDEX, to: POINT, 'snapToRoad?': YES_NO }),
  refuses: [
    ...COMMON,
    BAD_INDEX,
    REFUSALS.outside,
    { code: 'FIRST_POINT_PARKED', when: 'the start is on a stand, a runway or a pad' },
    { code: 'TIED_TO_BASE', when: 'the point is on an airfield: change its type first' },
    { code: 'CARRIES_OBJECTS', when: 'other groups stand on this ship' },
  ],
  returns: RETURNS,
  run(ctx, { groupId, index, to, snapToRoad = false }) {
    const found = routeOf(ctx.state, groupId),
      { placement, points } = found,
      ref = { kind: 'group', id: groupId };
    requireIndex(index, points);
    const road = snapToRoad && placement.category === 'vehicle' ? ctx.terrain?.roads.nearest(to, SNAP_M) : null,
      place = road ? { x: road.x, y: road.y } : to;
    if (index === 0) {
      if (isParked(placement.table)) throw new Refusal('FIRST_POINT_PARKED', ref);
      const from = points[0],
        by = { x: place.x - get(from, 'x'), y: place.y - get(from, 'y') };
      const { state, legs } = moveGroup(ctx, ctx.state, ref, by, 'keep'),
        { route } = groupById(state, groupId);
      return {
        state,
        changed: [ref],
        route,
        roadLegs: legs.length ? legs : roadLegs(route, ctx.terrain),
        warnings: roadWarnings(ctx, pointsOf(findGroup(state, groupId).table), legs, ref),
      };
    }
    if (['airdromeId', 'helipadId'].some((key) => get(points[index], key) !== undefined)) throw new Refusal('TIED_TO_BASE', { index });
    const moved = assign(points[index], { ...place, ...(road && { action: ON_ROAD }) });
    return saveRoute(ctx, found, points.with(index, moved));
  },
});

export const setWaypoint = defineOp({
  name: 'set_waypoint',
  touches: true,
  summary: 'Changes the settings of a point: name, height, speed or hour, type, formation; what is not given stays.',
  input: fields({ groupId: ID, index: INDEX, ...WAYPOINT_FIELDS }),
  refuses: [...COMMON, REFUSALS.notForCategory, REFUSALS.speedAndTime, LANDING, PAD, FIRST, BAD_INDEX],
  returns: RETURNS,
  run(ctx, { groupId, index, name, ...wanted }) {
    const found = routeOf(ctx.state, groupId),
      { placement, points } = found,
      { category } = placement;
    requireIndex(index, points);
    const wrong = index === 0 && ['etaS', 'type', 'airbaseId', 'padId'].find((field) => wanted[field] !== undefined);
    if (wrong) throw new Refusal('FIRST_POINT', { field: wrong });
    const changes = pointFields(ctx, placement, wanted, points[index]);
    if (index === 0) return named(setStart(ctx, found, changes), groupId, index, name);
    const leaves = wanted.type && !LANDS.includes(wanted.type) ? leftBase(category, points, index) : {};
    const result = saveRoute(ctx, found, points.with(index, assign(points[index], { ...leaves, ...changes })));
    return named(result, groupId, index, name);
  },
});

/** What changes for a point that lands no more: it is on no airfield, and flies at the height of the one before it. */
function leftBase(category, points, index) {
  const { altM, altRef } = { ...USUAL[category], ...likeBefore(category, points[index - 1]) },
    onBase = ['airdromeId', 'helipadId', 'linkUnit'].some((key) => get(points[index], key) !== undefined);
  const level = onBase ? { alt: altM, alt_type: altRef === 'AGL' ? 'RADIO' : 'BARO' } : {};
  return { ...NO_BASE, ...level };
}

/** The result with a point named: its name is changed where it is, in the dictionary or in the mission. */
function named(result, groupId, index, name) {
  const placement = findGroup(result.state, groupId);
  if (name === undefined || name === groupById(result.state, groupId).route[index].name) return result;
  const worded = setText(result.state, [...placement.path, 'route', 'points', index + 1, 'name'], name),
    state = touch(worded, originOf(result.state, placement));
  return { ...result, state, route: groupById(state, groupId).route };
}

/** The start of a flight in the air gives its height and its speed to the aircraft. */
function setStart(ctx, { placement, points }, { ETA_locked, ...changes }) {
  const { table, category } = placement,
    { alt, alt_type, speed } = changes,
    inTheAir = get(points[0], 'action') === 'Turning Point';
  const level = Object.fromEntries(Object.entries({ alt, alt_type, speed }).filter(([, value]) => value !== undefined));
  const units = isAircraft(category) && inTheAir && Object.keys(level).length ? mapUnits(table, () => level) : table;
  const { table: next, legs } = putRoute(ctx, { table: units, category }, [assign(points[0], changes), ...points.slice(1)]);
  const state = saveGroup(ctx.state, placement, next),
    ref = { kind: 'group', id: get(table, 'groupId') };
  return {
    state,
    changed: [ref],
    route: groupById(state, ref.id).route,
    roadLegs: legs,
    warnings: roadWarnings(ctx, pointsOf(next), legs, ref),
  };
}

export const deleteWaypoint = defineOp({
  name: 'delete_waypoint',
  touches: true,
  summary: 'Takes a point away, and its tasks with it.',
  input: fields({ groupId: ID, index: INDEX }),
  refuses: [...COMMON, LONELY, FIRST, BAD_INDEX],
  returns: { ...RETURNS, removedTasks: 'the tasks that went away with the point' },
  run(ctx, { groupId, index }) {
    const found = routeOf(ctx.state, groupId),
      { placement, points } = found;
    requireIndex(index, points);
    if (index === 0) throw new Refusal('FIRST_POINT', { index });
    const result = saveRoute(ctx, found, points.toSpliced(index, 1), { removedTasks: tasksOf(points[index]) });
    return { ...result, warnings: [...result.warnings, ...numberWarnings(placement.table)] };
  },
});

export const setRoadMode = defineOp({
  name: 'set_road_mode',
  touches: true,
  summary: 'Makes a ground group follow the roads, or leave them, on all of its route or on a part of it.',
  input: fields({
    groupId: ID,
    follow: YES_NO,
    'fromIndex?': INDEX,
    'toIndex?': INDEX,
    'offRoadFormation?': { enum: MARCH_FORMATIONS.filter((f) => f !== ON_ROAD) },
  }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.water,
    REFUSALS.noTime,
    { code: 'NOT_A_GROUND_GROUP', when: 'only ground groups follow the roads' },
    BAD_INDEX,
  ],
  returns: RETURNS,
  run(ctx, { groupId, follow, fromIndex = 0, toIndex, offRoadFormation = 'Off Road' }) {
    const { category } = findGroup(ctx.state, groupId);
    if (category !== 'vehicle') throw new Refusal('NOT_A_GROUND_GROUP', { category });
    const found = routeOf(ctx.state, groupId),
      { points } = found,
      last = toIndex ?? points.length - 1;
    requireIndex(Math.max(fromIndex, last), points);
    const changes = pointFields(ctx, { category }, { formation: follow ? ON_ROAD : offRoadFormation });
    return saveRoute(
      ctx,
      found,
      points.map((point, i) => (i >= fromIndex && i <= last ? assign(point, changes) : point)),
    );
  },
});
