/**
 * What the screen, the generator and the exports see of a mission: plain frozen objects, in the units of the API. Nothing outside
 * `src/core` walks
 * the Lua tables. A view is kept as long as its table does not change, so asking again costs almost nothing.
 *
 * @typedef {{ id: number, name: string, type: string, kind: string | null, x: number, y: number, headingDeg: number, skill: string | null,
 *   player: boolean, livery: string | null, onboard: string | null, callsign: string | null, stand: string | null, linkedTo: number | null,
 *   standId: string | null }} UnitView  `stand` is the name painted on the ground, that several may have; `standId` its number, that no
 *   other has; `kind` the DCS category of a static
 * @typedef {{ x: number, y: number, name: string, type: string, altM: number, altRef: 'MSL' | 'AGL', speedKmh: number, etaS: number,
 *   timeLocked: boolean, speedLocked: boolean, formation: string | null, airbaseId: number | null, padUnitId: number | null,
 *   tasks: number }} PointView
 * @typedef {{ id: number, name: string, side: string, country: string, countryId: number, category: string, x: number, y: number,
 *   headingDeg: number, units: UnitView[], route: PointView[], hidden: boolean, lateActivation: boolean, dead: boolean,
 *   followsRoads: boolean, players: number, task: string | null, frequencyMhz: number | null,
 *   orders: { roe?: number, alarm?: number, dispersalS?: number,
 *   immortal?: boolean, invisible?: boolean }, meta: object | null }} GroupView  `orders`: what its first point says, and nothing else
 */
import { get, isTable, keys, list, toJS } from './lua.js';
import { SIDES } from './state.js';
import { indexOf, zoneTables } from './walk.js';
import { degrees, normalDeg } from './geo.js';
import { translated } from './dictionary.js';
import { KMH, ON_ROAD, isAircraft, isPlayer } from './kinds.js';
import { ordersOf } from './orders.js';
import { entriesOf } from './entries.js';
import { entryView } from './jobs.js';

const POINT_TYPES = {
  'From Parking Area': 'parkingCold',
  'From Parking Area Hot': 'parkingHot',
  'From Runway': 'runway',
  'From Ground Area': 'groundCold',
  'From Ground Area Hot': 'groundHot',
  'Fly Over Point': 'flyOver',
  Landing: 'land',
  LandingReFuAr: 'landRefuelRearm',
};
const HPA_PER_MMHG = 1013.25 / 760;

const groupViews = new WeakMap(),
  lists = new WeakMap();

function number(value, otherwise = 0) {
  return typeof value === 'number' ? value : otherwise;
}

function text(value) {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : null;
}

/**
 * All the groups, in the order of the file.
 * @param {import('./state.js').State} state
 * @returns {ReadonlyArray<GroupView>}
 */
export function groups(state) {
  const { root } = state.docs.mission,
    dictionary = state.docs.dictionary?.root,
    known = lists.get(root);
  if (known && known.meta === state.meta.groups && known.dictionary === dictionary) return known.views;
  const views = Object.freeze(indexOf(root).all.map((placement) => groupView(state, placement)));
  lists.set(root, { meta: state.meta.groups, dictionary, views });
  return views;
}

/** One group, or undefined. */
export function groupById(state, id) {
  const placement = indexOf(state.docs.mission.root).groups.get(id);
  return placement && groupView(state, placement);
}

/** The group that a unit belongs to, or undefined. */
export function groupOfUnit(state, unitId) {
  const placement = indexOf(state.docs.mission.root).units.get(unitId);
  return placement && groupView(state, placement);
}

function groupView(state, { id, table, side, country, countryId, category }) {
  const meta = state.meta.groups[id] ?? null,
    dictionary = state.docs.dictionary?.root,
    known = groupViews.get(table);
  if (
    known &&
    known.view.meta === meta &&
    known.view.side === side &&
    known.view.countryId === countryId &&
    known.view.category === category &&
    known.dictionary === dictionary
  )
    return known.view;
  const units = Object.freeze(list(get(table, 'units')).map((unit) => unitView(state, unit, get(table, 'route', 'points', 1))));
  const points = list(get(table, 'route', 'points')),
    route = Object.freeze(points.map((point) => pointView(state, point, category)));
  const view = Object.freeze({
    id,
    name: translated(state, get(table, 'name')),
    side,
    country,
    countryId,
    category,
    x: number(get(table, 'x'), units[0]?.x),
    y: number(get(table, 'y'), units[0]?.y),
    headingDeg: units[0]?.headingDeg ?? 0,
    units,
    route,
    hidden: get(table, 'hidden') === true,
    lateActivation: get(table, 'lateActivation') === true,
    dead: get(table, 'dead') === true,
    followsRoads: category === 'vehicle' && route.some((p, i) => i > 0 && p.formation === ON_ROAD && route[i - 1].formation === ON_ROAD),
    players: units.filter((unit) => unit.player).length,
    task: text(get(table, 'task')),
    frequencyMhz: number(get(table, 'frequency'), null),
    orders: ordersOf(points[0], category),
    meta,
  });
  groupViews.set(table, { view, dictionary });
  return view;
}

function unitView(state, unit, firstPoint) {
  const skill = text(get(unit, 'skill'));
  return Object.freeze({
    id: get(unit, 'unitId'),
    name: translated(state, get(unit, 'name')),
    type: text(get(unit, 'type')) ?? '',
    kind: text(get(unit, 'category')),
    x: number(get(unit, 'x')),
    y: number(get(unit, 'y')),
    headingDeg: degrees(number(get(unit, 'heading'))),
    skill,
    player: isPlayer(skill),
    livery: text(get(unit, 'livery_id')),
    onboard: text(get(unit, 'onboard_num')),
    callsign: text(get(unit, 'callsign')) ?? text(get(unit, 'callsign', 'name')),
    stand: text(get(unit, 'parking_id')) ?? text(get(unit, 'parking')),
    standId: text(get(unit, 'parking')),
    linkedTo: number(get(firstPoint, 'linkUnit'), null),
  });
}

/** What a point is, by its name in the API. */
export function typeOfPoint(point) {
  return POINT_TYPES[get(point, 'action')] ?? 'turningPoint';
}

function pointView(state, point, category) {
  return Object.freeze({
    x: number(get(point, 'x')),
    y: number(get(point, 'y')),
    name: translated(state, get(point, 'name') ?? ''),
    type: typeOfPoint(point),
    altM: number(get(point, 'alt')),
    altRef: get(point, 'alt_type') === 'RADIO' ? 'AGL' : 'MSL',
    speedKmh: number(get(point, 'speed')) * KMH,
    etaS: number(get(point, 'ETA')),
    timeLocked: get(point, 'ETA_locked') === true,
    speedLocked: get(point, 'speed_locked') === true,
    formation: category === 'vehicle' ? (text(get(point, 'action')) ?? '') : null,
    airbaseId: number(get(point, 'airdromeId'), null),
    padUnitId: number(get(point, 'helipadId'), null),
    tasks: entriesOf(point).length,
  });
}

/**
 * What a group is told at a point of its route, in the order of the point; `PointView.tasks` says how many. No such point: an empty list.
 * @returns {ReturnType<typeof entryView>[]}
 */
export function tasksAt(state, groupId, index) {
  const placement = indexOf(state.docs.mission.root).groups.get(groupId);
  return entriesOf(list(get(placement?.table, 'route', 'points'))[index]).map((entry) => entryView(entry, placement.category));
}

/** The trigger zones: `{ id, name, shape: 'circle' | 'quad', x, y, radiusM, corners, hidden, linkedTo }`. */
export function zones(state) {
  return zoneTables(state.docs.mission.root).map((zone) => {
    const corners = list(get(zone, 'verticies')).map((c) => ({ x: number(get(c, 'x')), y: number(get(c, 'y')) }));
    return {
      id: get(zone, 'zoneId'),
      name: translated(state, get(zone, 'name')),
      shape: get(zone, 'type') === 2 ? 'quad' : 'circle',
      x: number(get(zone, 'x')),
      y: number(get(zone, 'y')),
      radiusM: number(get(zone, 'radius')),
      corners: corners.length ? corners : null,
      hidden: get(zone, 'hidden') === true,
      linkedTo: number(get(zone, 'linkUnit'), null),
    };
  });
}

/** The triggers, which are kept as they are: `{ index, name, rules, actions }`. */
export function triggers(state) {
  return list(get(state.docs.mission.root, 'trigrules')).map((rule, i) => ({
    index: i + 1,
    name: translated(state, get(rule, 'comment') ?? ''),
    rules: list(get(rule, 'rules')).map((r) => text(get(r, 'predicate')) ?? ''),
    actions: list(get(rule, 'actions')).map((a) => text(get(a, 'predicate')) ?? ''),
  }));
}

/** The drawings of the F10 map, kept as they are: `{ index, name, layer }`. */
export function drawings(state) {
  const layers = list(get(state.docs.mission.root, 'drawings', 'layers'));
  return layers
    .flatMap((layer) =>
      list(get(layer, 'objects')).map((o) => ({ name: text(get(o, 'name')) ?? '', layer: text(get(layer, 'name')) ?? '' })),
    )
    .map((drawing, i) => ({ index: i + 1, ...drawing }));
}

/** The day and the hour: `{ date: 'YYYY-MM-DD', startS }`, in the time of the theatre. */
export function clock(state) {
  const { root } = state.docs.mission,
    part = (name, length) => String(number(get(root, 'date', name))).padStart(length, '0');
  return { date: `${part('Year', 4)}-${part('Month', 2)}-${part('Day', 2)}`, startS: number(get(root, 'start_time')) };
}

/** The texts of the briefing. */
export function briefing(state) {
  const read = (key) => translated(state, get(state.docs.mission.root, key) ?? '');
  return {
    title: read('sortie'),
    situation: read('descriptionText'),
    blueTask: read('descriptionBlueTask'),
    redTask: read('descriptionRedTask'),
    neutralTask: read('descriptionNeutralsTask'),
  };
}

/** The weather. Winds say where they come from; the file says where they go. */
export function weather(state) {
  const table = get(state.docs.mission.root, 'weather'),
    wind = (altM, key) => ({
      altM,
      fromDeg: normalDeg(number(get(table, 'wind', key, 'dir')) + 180),
      speedKmh: number(get(table, 'wind', key, 'speed')) * KMH,
    });
  return {
    dynamic: number(get(table, 'atmosphere_type')) !== 0,
    preset: text(get(table, 'clouds', 'preset')),
    cloudBaseM: number(get(table, 'clouds', 'base')),
    cloudDensity: number(get(table, 'clouds', 'density')),
    precipitation: number(get(table, 'clouds', 'iprecptns')),
    temperatureC: number(get(table, 'season', 'temperature')),
    qnhHpa: Math.round(number(get(table, 'qnh'), 760) * HPA_PER_MMHG * 10) / 10,
    winds: [wind(0, 'atGround'), wind(2000, 'at2000'), wind(8000, 'at8000')],
    fog: fogOf(table),
    dust: get(table, 'enable_dust') === true ? { visibilityM: number(get(table, 'dust_density')) } : null,
  };
}

/** The fog at the start: in the recent form if the mission has it, else in the old one. */
function fogOf(table) {
  const start = get(table, 'fog2', 'manual', 1) ?? (get(table, 'enable_fog') === true ? get(table, 'fog') : undefined);
  return isTable(start) ? { visibilityM: number(get(start, 'visibility')), thicknessM: number(get(start, 'thickness')) } : null;
}

/** The ids of the countries of each side. */
export function countriesOfSides(state) {
  return Object.fromEntries(SIDES.map((side) => [side, list(get(state.docs.mission.root, 'coalitions', side))]));
}

/** The point that each side calls bullseye. */
export function bullseyes(state) {
  const point = (side) => ({
    x: number(get(state.docs.mission.root, 'coalition', side, 'bullseye', 'x')),
    y: number(get(state.docs.mission.root, 'coalition', side, 'bullseye', 'y')),
  });
  return Object.fromEntries(SIDES.map((side) => [side, point(side)]));
}

/** The side of each airfield, by its DCS id. */
export function airbaseSides(state) {
  const airports = get(state.docs.warehouses?.root, 'airports');
  if (!isTable(airports)) return {};
  return Object.fromEntries(keys(airports).map((id) => [id, sideOfWarehouse(get(airports, id, 'coalition'))]));
}

function sideOfWarehouse(value) {
  const side = String(value ?? '').toLowerCase();
  return side === 'neutral' || !SIDES.includes(side) ? 'neutrals' : side;
}

/** The airfield that a flight starts from, by the view of its group, or null. */
export function startsFrom({ category, route }) {
  return isAircraft(category) && route[0] && route[0].type !== 'turningPoint' ? route[0].airbaseId : null;
}

/** The Lua table of a group as plain JavaScript, to show it. No operation writes one. */
export function rawGroup(state, id) {
  return toJS(indexOf(state.docs.mission.root).groups.get(id)?.table);
}
