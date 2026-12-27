/**
 * The route of a group. DCS will not save a mission whose hours and speeds do not hold together: the first point has a fixed hour, and each
 * other point
 * has either a fixed speed, from which its hour follows, or a fixed hour, from which its speed follows.
 */
import { assign, fromJS, get, isTable, keys, list, relist, setIn } from './lua.js';
import { distance, headingTo, radians } from './geo.js';
import { requireGround, requireInside, waterOnLeg } from './ground.js';
import { mapUnits } from './edit.js';
import { Refusal } from './refusal.js';

const KMH = 3.6;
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
export const MARCH_FORMATIONS = ['Off Road', 'On Road', 'Rank', 'Cone', 'Vee', 'Diamond', 'EchelonL', 'EchelonR'];
const ON_ROAD = 'On Road';
const POINT_TYPES = {
  turningPoint: { type: 'Turning Point', action: 'Turning Point' },
  flyOver: { type: 'Turning Point', action: 'Fly Over Point' },
  land: { type: 'Land', action: 'Landing' },
  landRefuelRearm: { type: 'LandingReFuAr', action: 'LandingReFuAr' },
};
export const WAYPOINT_TYPES = Object.keys(POINT_TYPES);
const OWN_HEADING = ['From Ground Area', 'From Ground Area Hot'];
const FIELDS_OF_AIRCRAFT = ['type', 'altM', 'altRef', 'airbaseId'];

const isAircraft = (category) => category === 'plane' || category === 'helicopter';
const xy = (table) => ({ x: get(table, 'x'), y: get(table, 'y') });

/** The tables of the points of a group. */
export function pointsOf(table) {
  return list(get(table, 'route', 'points'));
}

/** Does the group start from a stand, a runway or a pad? Its first point is then tied to a base, and the group with it. */
export function isParked(table) {
  return isTied(pointsOf(table)[0]);
}

function isTied(point) {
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

/** A whole new waypoint: what the input does not say takes the usual values of the category. */
export function waypoint(ctx, category, input) {
  const { speedKmh, altM, altRef } = USUAL[category],
    usual = isAircraft(category) ? { altM, altRef } : {};
  const action = category === 'vehicle' ? { formation: 'Off Road' } : {};
  const speed = input.etaS === undefined ? { speedKmh } : {};
  return newPoint({ x: input.pos.x, y: input.pos.y, ...pointFields(ctx, category, { ...usual, ...action, ...speed, ...input }) });
}

/**
 * The fields of a point of the Lua table, from those of the API. Refused: NOT_FOR_CATEGORY, SPEED_AND_TIME, and an airfield that is
 * unknown.
 */
export function pointFields(ctx, category, input) {
  for (const field of Object.keys(input)) {
    const wrong = FIELDS_OF_AIRCRAFT.includes(field) ? !isAircraft(category) : field === 'formation' && category !== 'vehicle';
    if (wrong) throw new Refusal('NOT_FOR_CATEGORY', { field, category });
  }
  const { name, altM, altRef, speedKmh, etaS, type, formation, airbaseId } = input;
  if (speedKmh !== undefined && etaS !== undefined) throw new Refusal('SPEED_AND_TIME');
  return {
    ...(name !== undefined && { name }),
    ...(altM !== undefined && { alt: altM }),
    ...(altRef !== undefined && { alt_type: altRef === 'AGL' ? 'RADIO' : 'BARO' }),
    ...(speedKmh !== undefined && { speed: speedKmh / KMH, speed_locked: true, ETA_locked: false }),
    ...(etaS !== undefined && { ETA: etaS, ETA_locked: true, speed_locked: false }),
    ...(formation !== undefined && { type: 'Turning Point', action: formation, formation_template: '' }),
    ...landing(ctx, type, airbaseId),
  };
}

function landing({ terrain }, type, airbaseId) {
  if (type === undefined && airbaseId === undefined) return {};
  if (airbaseId === undefined) return POINT_TYPES[type];
  const field = terrain?.airfields.find((a) => a.id === airbaseId);
  if (terrain && !field) throw new Refusal('NOT_FOUND', { kind: 'airbase', id: airbaseId });
  return { ...POINT_TYPES[type ?? 'land'], airdromeId: airbaseId, ...(field && { x: field.x, y: field.y, alt: 0, alt_type: 'BARO' }) };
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
 *   `unknown`: DCS will look for a road that we do not know. For a `road`, `points` is the path, and `lengthM` counts the way to it
 */
export function roadLegs(points, terrain) {
  return points.slice(1).map((to, i) => {
    const from = points[i],
      straight = { from: i, to: i + 1, kind: 'offRoad', lengthM: distance(from, to), points: null };
    if (from.formation !== ON_ROAD || to.formation !== ON_ROAD) return straight;
    const path = pathBetween(terrain, { x: from.x, y: from.y }, { x: to.x, y: to.y });
    if (!path) return { ...straight, kind: 'unknown' };
    return { ...straight, kind: 'road', lengthM: path.lengthM + path.offRoadM[0] + path.offRoadM[1], points: path.points };
  });
}

function legsOf(points, terrain) {
  return roadLegs(
    points.map((p) => ({ ...xy(p), formation: get(p, 'action') })),
    terrain,
  );
}

/** The points with the hours and speeds that follow from them. A leg that did not change keeps the time DCS gave it. */
function retime(before, points, legs, category) {
  const { speedKmh, maxKmh } = USUAL[category];
  let hour = get(points[0], 'ETA') ?? 0;
  return points.map((point, i) => {
    if (!i) return assign(point, { ETA: hour, ETA_locked: true, speed_locked: true });
    const { lengthM } = legs[i - 1],
      start = hour,
      at = before.indexOf(point),
      fixed = get(point, 'ETA_locked') === true;
    const takes = at > 0 && before[at - 1] === points[i - 1] ? get(point, 'ETA') - get(points[i - 1], 'ETA') : 0;
    if (takes > 0 && (!fixed || get(point, 'ETA') === start + takes)) {
      hour = start === get(points[i - 1], 'ETA') ? get(point, 'ETA') : start + takes;
      return assign(point, { ETA: hour });
    }
    if (!fixed) {
      const speed = get(point, 'speed') > 0 ? get(point, 'speed') : speedKmh / KMH;
      hour = start + lengthM / speed;
      return assign(point, { ETA: hour, ETA_locked: false, speed, speed_locked: true });
    }
    hour = get(point, 'ETA');
    const speed = lengthM / (hour - start);
    if (!(hour > start) || speed * KMH > maxKmh)
      throw new Refusal('UNREACHABLE_TIME', { index: i, earliestS: Math.ceil(start + (lengthM / maxKmh) * KMH) });
    return assign(point, { speed, speed_locked: false });
  });
}

/** Refuses a leg across the water, and a point where the group cannot stand. Only what is new is looked at. */
function requireRoute({ terrain }, category, before, points) {
  points.forEach((point, i) => {
    if (before.includes(point) && (!i || before[before.indexOf(point) - 1] === points[i - 1])) return;
    const place = xy(point),
      road = get(point, 'action') === ON_ROAD;
    if (isAircraft(category)) requireInside(terrain, place);
    else if (i && !before.includes(point) && !road) requireGround(terrain, category, place, {}, { index: i });
    if (!i || category !== 'vehicle' || (road && get(points[i - 1], 'action') === ON_ROAD)) return;
    const wet = waterOnLeg(terrain, xy(points[i - 1]), place);
    if (wet) throw new Refusal('BAD_GROUND', { why: 'water', index: i, ...wet });
  });
}

/**
 * The table of a group with another route: hours, headings and the place of the group follow; the paths that DCS had kept go away.
 * @param {{ terrain: object | null }} ctx
 * @param {{ table: object, category: string }} placement
 * @param {object[]} points  the tables of the points, the start first
 * @returns {{ table: object, legs: object[] }}
 */
export function putRoute(ctx, { table, category }, points) {
  const before = pointsOf(table),
    legs = legsOf(points, ctx.terrain);
  requireRoute(ctx, category, before, points);
  const timed = retime(before, points, legs, category),
    start = xy(timed[0]);
  const old = get(table, 'route', 'points');
  let next = setIn(table, ['route', 'points'], relist(isTable(old) ? old : fromJS({}), timed));
  if (!same(before, timed)) next = withoutSpans(next, category);
  next = assign(next, { ...start, ...(get(timed[0], 'ETA') !== get(table, 'start_time') && { start_time: get(timed[0], 'ETA') }) });
  const moved = [0, 1].some((i) => !timed[i] !== !before[i] || (timed[i] && distance(xy(timed[i]), xy(before[i])) > 0));
  return { table: moved ? aimed(next, category) : next, legs };
}

/**
 * The table of a group moved as a whole, its route with it. The points that are tied to a base stay there.
 * @returns {{ table: object, legs: object[] }}
 */
export function shiftGroup(ctx, { table, category }, by) {
  const moved = (t) => assign(t, { x: get(t, 'x') + by.x, y: get(t, 'y') + by.y });
  const points = pointsOf(table),
    next = points.map((point) => (isTied(point) ? point : moved(point)));
  const units = get(table, 'units'),
    placed = setIn(moved(table), ['units'], relist(units, list(units).map(moved)));
  if (points.some(isTied)) return putRoute(ctx, { table: placed, category }, next);
  requireRoute(ctx, category, [], next);
  const shifted = setIn(placed, ['route', 'points'], relist(get(table, 'route', 'points'), next));
  return { table: withoutSpans(shifted, category), legs: legsOf(next, ctx.terrain) };
}

function same(before, after) {
  return before.length === after.length && before.every((point, i) => point === after[i]);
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
  return withHeading(table, category, () => headingTo(xy(start), xy(next)));
}

/** The table of a group with the heading of its units changed; `headingOf(unit, i)` in degrees. */
export function withHeading(table, category, headingOf) {
  return mapUnits(table, (unit, i) => headingFields(category, headingOf(unit, i)));
}

/** An aircraft also carries the opposite angle. */
export function headingFields(category, headingDeg) {
  const heading = radians(headingDeg);
  return isAircraft(category) ? { heading, psi: -heading } : { heading };
}
