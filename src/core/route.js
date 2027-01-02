/**
 * The route of a group. DCS will not save a mission whose hours and speeds do not hold together: the first point has a fixed hour, and each
 * other point
 * has either a fixed speed, from which its hour follows, or a fixed hour, from which its speed follows.
 */
import { assign, fromJS, get, isTable, keys, list, relist, setIn } from './lua.js';
import { degrees, distance, headingTo, radians, turn } from './geo.js';
import { landOnLeg, requireGround, requireInside, waterOnLeg } from './ground.js';
import { mapUnits } from './edit.js';
import { translated } from './dictionary.js';
import { hullOf, requireHull } from './hulls.js';
import { onPad, requirePad } from './pads.js';
import { KMH, ON_ROAD, isAircraft, placeOf } from './kinds.js';
import { Refusal } from './refusal.js';
import { isWait } from './session.js';

/** km/h and metres for a point that does not say; a helicopter counts its height from the ground. */
export const USUAL = {
  vehicle: { speedKmh: 40, altM: 0, altRef: 'MSL', maxKmh: 120 },
  ship: { speedKmh: 30, altM: 0, altRef: 'MSL', maxKmh: 80 },
  helicopter: { speedKmh: 180, altM: 100, altRef: 'AGL', maxKmh: 400 },
  plane: { speedKmh: 540, altM: 1000, altRef: 'MSL', maxKmh: 3000 },
};
/**
 * The formations a ground group can march in. `Custom` needs a model that the mission must also hold: DCS drops it in silence without one.
 */
export const MARCH_FORMATIONS = ['Off Road', ON_ROAD, 'Rank', 'Cone', 'Vee', 'Diamond', 'EchelonL', 'EchelonR'];
const POINT_TYPES = {
  turningPoint: { type: 'Turning Point', action: 'Turning Point' },
  flyOver: { type: 'Turning Point', action: 'Fly Over Point' },
  land: { type: 'Land', action: 'Landing' },
  landRefuelRearm: { type: 'LandingReFuAr', action: 'LandingReFuAr', timeReFuAr: 10 }, // minutes, those of the DCS editor
};
export const WAYPOINT_TYPES = Object.keys(POINT_TYPES);
/** The points where a flight comes down. */
export const LANDS = ['land', 'landRefuelRearm'];
const OWN_HEADING = ['From Ground Area', 'From Ground Area Hot'];
/** A route that passes this close to its start comes back to it. */
const LOOP_M = 300;
/** A point « On Road » that is further than this from its road is a place across country, and is left there. */
export const NEAR_ROAD_M = 600;
const FIELDS_OF_AIRCRAFT = ['type', 'altM', 'altRef', 'airbaseId', 'padId'];
/** Two points closer than this make no leg that a heading could be read from. */
const NO_LEG_M = 1;

/** The tables of the points of a group. */
export function pointsOf(table) {
  return list(get(table, 'route', 'points'));
}

/** Does the group start from a stand, a runway or a pad? Its first point is then tied to a base, and the group with it. */
export function isParked(table) {
  return isTied(pointsOf(table)[0]);
}

/**
 * Does this route come back to its start, wherever it ends? A point near the start that leads away from it is no return: a convoy may
 * leave its yard in small steps.
 */
export function comesBack(table) {
  const [start, ...rest] = pointsOf(table).map(placeOf),
    farM = rest.map((place) => distance(start, place));
  return farM.some((metres, i) => i > 0 && metres < LOOP_M && metres < farM[i - 1]);
}

/** Is this point tied to an airfield, a pad or a ship? */
export function isTied(point) {
  return ['airdromeId', 'helipadId', 'linkUnit'].some((key) => get(point, key) !== undefined);
}

/** A point as DCS writes one, from the fields that `pointFields` gives. */
export function newPoint(fields) {
  return fromJS({
    alt: 0,
    type: 'Turning Point',
    action: 'Turning Point',
    alt_type: 'BARO',
    formation_template: '',
    ETA: 0,
    ETA_locked: false,
    speed: 0,
    speed_locked: true,
    name: '',
    task: { id: 'ComboTask', params: { tasks: {} } },
    ...fields,
  });
}

/** A whole new waypoint of a group: what the input does not say takes the usual values of its category. */
export function waypoint(ctx, group, input) {
  const { category } = group,
    { speedKmh, altM, altRef } = USUAL[category],
    usual = isAircraft(category) ? { altM, altRef } : {};
  const action = category === 'vehicle' ? { formation: 'Off Road' } : {};
  const speed = input.etaS === undefined ? { speedKmh } : {};
  return newPoint({ x: input.pos.x, y: input.pos.y, ...pointFields(ctx, group, { ...usual, ...action, ...speed, ...input }) });
}

/**
 * The fields of a point of the Lua table, from those of the API. `old` is the point that they change, if any. Refused: NOT_FOR_CATEGORY,
 * SPEED_AND_TIME, BAD_VALUE for a speed that such a group never has or for an airfield and a pad together, NEED_AIRBASE, WRONG_PAD, and
 * NOT_FOUND for an airfield or a pad that is unknown.
 * @param {{ category: string, side: string }} group
 */
export function pointFields(ctx, group, input, old = null) {
  const { category } = group;
  for (const field of Object.keys(input)) {
    const wrong = FIELDS_OF_AIRCRAFT.includes(field) ? !isAircraft(category) : field === 'formation' && category !== 'vehicle';
    if (wrong) throw new Refusal('NOT_FOR_CATEGORY', { field, category });
  }
  const { name, altM, altRef, speedKmh, etaS, type, formation, airbaseId, padId } = input;
  if (speedKmh !== undefined && etaS !== undefined && !isAircraft(category)) throw new Refusal('SPEED_AND_TIME');
  if (speedKmh > USUAL[category].maxKmh) throw new Refusal('BAD_VALUE', { field: 'speedKmh', maximum: USUAL[category].maxKmh });
  return {
    ...(name !== undefined && { name }),
    ...(altM !== undefined && { alt: altM }),
    ...(altRef !== undefined && { alt_type: altRef === 'AGL' ? 'RADIO' : 'BARO' }),
    ...(speedKmh !== undefined && { speed: speedKmh / KMH, speed_locked: true, ETA_locked: false }),
    // with both, the speed is what it flies, and the rest of the time it waits at the point before: `retime` sees to it
    ...(etaS !== undefined && { ETA: etaS, ETA_locked: true, speed_locked: speedKmh !== undefined }),
    ...(formation !== undefined && { type: 'Turning Point', action: formation, formation_template: '' }),
    ...typeAndBase(ctx, group, { type, airbaseId, padId }, old),
  };
}

/** What ties a point to nothing. */
export const NO_BASE = { airdromeId: undefined, helipadId: undefined, linkUnit: undefined };

/**
 * What a point is, and the airfield or the pad it is on. One that lands is always on a base: the one that is given, or the one it has
 * already.
 */
function typeAndBase(ctx, group, { type, airbaseId, padId }, old) {
  if (airbaseId === undefined && padId === undefined) {
    if (LANDS.includes(type) && !isTied(old)) throw new Refusal('NEED_AIRBASE', { type });
    return type === undefined ? {} : pointType(type, old);
  }
  if (airbaseId !== undefined && padId !== undefined) throw new Refusal('BAD_VALUE', { field: 'airbaseId', with: 'padId' });
  const flight = { type: get(group.table, 'units', 1, 'type'), ...group },
    place = padId === undefined ? requireAirbase(ctx, airbaseId) : placeOf(requirePad(ctx, padId, flight)),
    tie = padId === undefined ? { airdromeId: airbaseId } : onPad(padId);
  return { ...pointType(type ?? 'land', old), ...NO_BASE, ...tie, ...(place && { x: place.x, y: place.y, alt: 0, alt_type: 'BARO' }) };
}

/** The fields of a type of point. One that already took fuel there takes as long as before; any other takes none. */
function pointType(type, old) {
  const fields = POINT_TYPES[type];
  return { timeReFuAr: undefined, ...fields, ...(fields.timeReFuAr && { timeReFuAr: get(old, 'timeReFuAr') ?? fields.timeReFuAr }) };
}

/** The airfield as the terrain knows it, or null without one: then the list of the theatre says whether it exists. */
function requireAirbase({ terrain, tables, state }, id) {
  const known = tables.theatres.theatres[state.theatre]?.airports,
    field = terrain?.airfields.find((airfield) => airfield.id === id);
  if (terrain ? !field : known && !Object.hasOwn(known, id)) throw new Refusal('NOT_FOUND', { kind: 'airbase', id });
  return field ?? null;
}

// ---------------------------------------------------------------- the legs

const paths = new WeakMap();
const KEPT_PATHS = 400;

/**
 * The path on the roads between two points. While a point is dragged, the legs that do not move are asked for again and again: they are
 * kept.
 */
function pathBetween(terrain, a, b) {
  if (!terrain) return null;
  if (!paths.has(terrain)) paths.set(terrain, new Map());
  const known = paths.get(terrain),
    key = `${a.x} ${a.y} ${b.x} ${b.y}`;
  if (!known.has(key)) {
    if (known.size >= KEPT_PATHS) known.delete(known.keys().next().value);
    known.set(key, terrain.roads.path(a, b));
  }
  return known.get(key);
}

/**
 * The legs of a route: DCS follows the roads only between two points that are both « On Road ».
 * @param {{ x: number, y: number, formation: string | null }[]} points  as in `GroupView.route`
 * @param {object | null} terrain
 * @returns {{ from: number, to: number, kind: 'road' | 'unknown' | 'offRoad', lengthM: number, points: { x: number, y: number }[] | null
 *   }[]}
 *   `unknown`: DCS will look for a road that we do not know. For a `road`, `points` is the path, `offRoadM` the way across country from
 *   each end to it, and `lengthM` counts them
 */
export function roadLegs(points, terrain) {
  return points.slice(1).map((to, i) => {
    const from = points[i],
      straight = { from: i, to: i + 1, kind: 'offRoad', lengthM: distance(from, to), points: null };
    if (from.formation !== ON_ROAD || to.formation !== ON_ROAD) return straight;
    const path = pathBetween(terrain, { x: from.x, y: from.y }, { x: to.x, y: to.y });
    if (!path) return { ...straight, kind: 'unknown' };
    const { lengthM, offRoadM, points: way } = path;
    return { ...straight, kind: 'road', lengthM: lengthM + offRoadM[0] + offRoadM[1], points: way, offRoadM };
  });
}

function legsOf(points, terrain) {
  return roadLegs(
    points.map((p) => ({ ...placeOf(p), formation: get(p, 'action') })),
    terrain,
  );
}

const sameLook = (a, b, fields) => fields.every((key) => get(a, key) === get(b, key));
/** Do two points lie at the same place, and is the group in the same formation there? The way between two points hangs on nothing else. */
const sameSpot = (a, b) => sameLook(a, b, ['x', 'y', 'action']);
/** Does a group come to both in the same way: at this speed, or at this hour? */
const sameArrival = (a, b) =>
  sameLook(a, b, ['speed', 'speed_locked', 'ETA_locked']) && (get(a, 'ETA_locked') !== true || sameLook(a, b, ['ETA']));

/** The old leg that goes the same way as the one that ends at point `i`, as its two ends, or null. That of the same place comes first. */
function oldLeg(before, points, i) {
  const same = (k) => k > 0 && k < before.length && sameSpot(before[k], points[i]) && sameSpot(before[k - 1], points[i - 1]);
  const at = same(i) ? i : before.findIndex((_, k) => same(k));
  return at < 0 ? null : { from: before[at - 1], to: before[at] };
}

/** Is this still the start that DCS wrote? Its hour is always fixed. */
const isStart = (before, first) => Boolean(before) && sameSpot(before, first) && get(first, 'ETA_locked') === true;

/** Does the flight wait before this leg, on its stand or on a racetrack? Its hour is fixed, and it flies faster than that. */
function waitsBefore(from, to) {
  const took = get(to, 'ETA') - get(from, 'ETA'), speed = get(to, 'speed');
  return get(to, 'ETA_locked') === true && took > 0 && speed > 0 && isWait(took, distance(placeOf(from), placeOf(to)) / speed);
}
/** Was this point, with its speed, one that its flight waited for? It moved, or its hour did: not both. */
const waitedFor = (before, point) => before.some((old, k) => k > 0 && sameLook(old, point, ['speed'])
  && (sameSpot(old, point) || sameLook(old, point, ['ETA'])) && waitsBefore(before[k - 1], old));

/**
 * The points with the hours and speeds that follow from them. A leg that goes the same way keeps the time that DCS gave it, for DCS knows
 * the road better than we do; with another speed, it takes as much more or less. An aircraft that has its hour and its speed keeps both: it
 * waits before it goes, for as long as it is too early.
 */
function retime(before, points, legs, category) {
  const { speedKmh, maxKmh } = USUAL[category],
    [first] = points;
  const isAsked = (point) => get(point, 'speed_locked') === true && get(point, 'ETA_locked') === true
    && !before.some((old) => sameLook(old, point, ['ETA', 'speed', 'speed_locked']));
  let hour = get(first, 'ETA') ?? 0;
  return points.map((point, i) => {
    if (!i) return isStart(before[0], first) ? first : assign(first, { ETA: hour, ETA_locked: true, speed_locked: true });
    const old = oldLeg(before, points, i),
      took = old ? get(old.to, 'ETA') - get(old.from, 'ETA') : 0,
      start = hour,
      fixed = get(point, 'ETA_locked') === true;
    const hourBefore = old && (start === get(old.from, 'ETA') ? get(old.to, 'ETA') : took > 0 ? start + took : null);
    if (hourBefore !== null && sameArrival(old.to, point) && (!fixed || get(point, 'ETA') === hourBefore)) {
      hour = hourBefore;
      return assign(point, { ETA: hour });
    }
    const isKnown = took > 0 && get(old.to, 'speed') > 0 && !(isAircraft(category) && waitsBefore(old.from, old.to)),
      lengthM = isKnown ? took * get(old.to, 'speed') : legs[i - 1].lengthM;
    if (!fixed) {
      const speed = get(point, 'speed') > 0 ? get(point, 'speed') : speedKmh / KMH;
      hour = start + lengthM / speed;
      return assign(point, { ETA: hour, ETA_locked: false, speed, speed_locked: true });
    }
    hour = get(point, 'ETA');
    const needed = lengthM / (hour - start);
    if (!(hour > start) || needed * KMH > maxKmh)
      throw new Refusal('UNREACHABLE_TIME', { index: i, earliestS: Math.ceil(start + (lengthM / maxKmh) * KMH) });
    const own = get(point, 'speed');
    if (isAsked(point) && own < needed * (1 - 1e-6)) throw new Refusal('SPEED_AND_TIME');
    const isBoth = isAircraft(category) && (isAsked(point) || waitedFor(before, point));
    return assign(point, { speed: isBoth ? Math.max(needed, own) : needed, speed_locked: false });
  });
}

/** What a group cannot cross, by its category: what finds it on a leg, and how the refusal calls it. */
const ACROSS = { vehicle: { barred: waterOnLeg, why: 'water' }, ship: { barred: landOnLeg, why: 'land' } };

/** Did the group cross that already to come to this point? The file had it so: that is no reason to refuse to take a unit away. */
function wasBarred(terrain, barred, before, point) {
  const at = before.findIndex((old) => sameSpot(old, point));
  return at > 0 && Boolean(barred(terrain, placeOf(before[at - 1]), placeOf(point)));
}

/**
 * Refuses a leg across the water, or across the land for a ship, and a point where the group cannot stand. Only what is new is looked at.
 */
function requireRoute({ terrain, anyGround, anyLeg = anyGround, anyPoint = anyGround }, category, before, points) {
  points.forEach((point, i) => {
    const place = placeOf(point),
      road = get(point, 'action') === ON_ROAD,
      isNew = !before.some((old) => sameSpot(old, point));
    if (isNew && isAircraft(category)) requireInside(terrain, place);
    if (isNew && i && !isAircraft(category) && !road) requireGround(terrain, category, place, { anyGround: anyPoint }, { index: i });
    if (anyLeg || !i || !(category in ACROSS) || oldLeg(before, points, i) || (road && get(points[i - 1], 'action') === ON_ROAD)) return;
    const { barred, why } = ACROSS[category],
      at = barred(terrain, placeOf(points[i - 1]), place);
    if (at && !wasBarred(terrain, barred, before, point)) throw new Refusal('BAD_GROUND', { why, index: i, ...at });
  });
}

/**
 * The table of a group with another route: hours, headings and the place of the group follow, and nothing else. Where the way changes, the
 * paths that DCS had kept go away.
 * @param {{ terrain: object | null }} ctx
 * @param {{ table: object, category: string }} placement
 * @param {object[]} points  the tables of the points, the start first
 * @param {{ swing?: boolean }} [how]  the route was changed by hand: a group of ships turns with its first leg (see `swung`)
 * @returns {{ table: object, legs: object[] }}
 */
export function putRoute(ctx, { table, category }, points, { swing = false } = {}) {
  const before = pointsOf(table),
    legs = legsOf(points, ctx.terrain);
  requireRoute(ctx, category, before, points);
  const timed = retime(before, points, legs, category),
    old = get(table, 'route', 'points');
  let next = setIn(table, ['route', 'points'], relist(isTable(old) ? old : fromJS({}), timed));
  if (before.length !== timed.length || !timed.every((point, i) => sameSpot(point, before[i]))) next = withoutSpans(next, category);
  const [moved, turned] = [0, 1].map((i) => !timed[i] !== !before[i] || (timed[i] && !sameLook(timed[i], before[i], ['x', 'y'])));
  if (moved) next = assign(next, placeOf(timed[0]));
  if (get(timed[0], 'ETA') !== get(before[0], 'ETA')) next = assign(next, { start_time: get(timed[0], 'ETA') });
  const isFleet = swing && category === 'ship',
    placed = isFleet ? swung(next, before, timed) : next,
    // a point that was put on the start gives no heading: the ships keep theirs, which the next leg is measured from
    isAimed = (moved || turned) && !(isFleet && timed.length > 1 && firstLeg(timed) === null),
    done = isAimed ? aimed(placed, category) : placed;
  if (placed !== next) requireSwing(ctx, table, done);
  return { table: done, legs };
}

/** The heading of the first leg of these points, or null when there is none. */
function firstLeg([start, next]) {
  if (!next) return null;
  const from = placeOf(start),
    to = placeOf(next);
  return distance(from, to) < NO_LEG_M ? null : headingTo(from, to);
}

/**
 * The table of a group of ships whose first leg takes another heading: they turn with it, as one piece, around the first one, and by as
 * much. Without a former leg, by what the first ship has to turn: a file whose headings do not follow its route does not jump.
 */
function swung(table, before, points) {
  const heading = firstLeg(points),
    [lead] = list(get(table, 'units')),
    headingOf = (unit) => degrees(get(unit, 'heading') ?? 0);
  if (heading === null) return table;
  const byDeg = heading - (firstLeg(before) ?? headingOf(lead)),
    pivot = placeOf(lead);
  if (Math.abs(byDeg) < 1e-9) return table;
  return mapUnits(table, (unit) => ({ ...turn(placeOf(unit), pivot, byDeg), ...headingFields('ship', headingOf(unit) + byDeg) }));
}

/** Why the hull of a ship does not fit where it is, or null. */
function misfit(ctx, unit) {
  try {
    requireHull(ctx, hullOf(unit));
    return null;
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    return error;
  }
}

/**
 * Refuses a turn that puts a ship on land: BAD_GROUND, `why` swing, with its name (OUTSIDE_THEATRE off the map). One that did not fit where
 * it was, in a harbour or by a coast that we only know roughly, is no reason.
 * @param {object} before  the table of the group before it turned
 * @param {object} after  the same, turned
 */
export function requireSwing(ctx, before, after) {
  const was = new Map(list(get(before, 'units')).map((unit) => [get(unit, 'unitId'), unit]));
  for (const unit of list(get(after, 'units'))) {
    const unitId = get(unit, 'unitId'),
      refused = misfit(ctx, unit);
    if (!refused || misfit(ctx, was.get(unitId))) continue;
    if (refused.code !== 'BAD_GROUND') throw refused;
    throw new Refusal('BAD_GROUND', { why: 'swing', name: translated(ctx.state, get(unit, 'name')), unitId, ...placeOf(unit) });
  }
}

/**
 * The points of a round that was moved, each of those that follow the roads back on the road that it takes, when that is near. The start
 * stays where the group was put, and so do the points that come back on it: the round still closes.
 */
export function backOnRoads(terrain, points) {
  const start = placeOf(points[0]),
    legs = legsOf(points, terrain);
  return points.map((point, i) => {
    const [before, after] = [legs[i - 1], legs[i]].map((leg) => (leg?.kind === 'road' ? leg : null));
    const farM = before ? before.offRoadM[1] : after ? after.offRoadM[0] : Infinity;
    if (farM >= NEAR_ROAD_M || distance(placeOf(point), start) < LOOP_M) return point;
    const { x, y } = before ? before.points.at(-1) : after.points[0];
    return assign(point, { x, y });
  });
}

/**
 * The table of a group moved as a whole, its route with it. The points that are tied to a base stay there. `toRoads`: see backOnRoads().
 * @returns {{ table: object, legs: object[] }}
 */
export function shiftGroup(ctx, { table, category }, by, { toRoads = false } = {}) {
  const moved = (t) => assign(t, { x: get(t, 'x') + by.x, y: get(t, 'y') + by.y });
  const points = pointsOf(table),
    shifted = points.map((point) => (isTied(point) ? point : moved(point))),
    next = toRoads ? backOnRoads(ctx.terrain, shifted) : shifted;
  const units = get(table, 'units'),
    placed = setIn(moved(table), ['units'], relist(units, list(units).map(moved)));
  if (points.some(isTied)) return putRoute(ctx, { table: placed, category }, next);
  requireRoute(ctx, category, [], next);
  // across country the legs are as long as they were; on the roads the way is another one, and so are the hours
  const legs = legsOf(next, ctx.terrain),
    timed = legs.some(({ kind }) => kind === 'road') ? retime(points, next, legs, category) : next;
  const led = setIn(placed, ['route', 'points'], relist(get(table, 'route', 'points'), timed));
  return { table: withoutSpans(led, category), legs };
}

/** The path between two points as DCS last computed it: an empty list makes it compute again when the mission is opened. */
export function withoutSpans(table, category) {
  const spans = get(table, 'route', 'spans'),
    empty = isTable(spans) ? keys(spans).length === 0 : category !== 'vehicle';
  return empty ? table : setIn(table, ['route', 'spans'], {});
}

/** DCS turns every unit along the first leg, unless the group starts from the ground at the headings that were set. */
function aimed(table, category) {
  const [start, next] = pointsOf(table);
  if (!next || OWN_HEADING.includes(get(start, 'action')) || get(table, 'manualHeading') === true) return table;
  return withHeading(table, category, () => headingTo(placeOf(start), placeOf(next)));
}

/** The table of a group with the heading of its units changed; `headingOf(unit, i)` in degrees. */
export function withHeading(table, category, headingOf) {
  return mapUnits(table, (unit, i) => headingFields(category, headingOf(unit, i)));
}

/** An aircraft also carries the opposite angle. */
export function headingFields(category, headingDeg) {
  const heading = radians(headingDeg);
  if (!isAircraft(category)) return { heading };
  // the editor keeps an aircraft between -π and π, and leaves ships and vehicles as they are
  const around = heading > Math.PI ? heading - 2 * Math.PI : heading;
  return { heading: around, psi: 0 - around };
}
