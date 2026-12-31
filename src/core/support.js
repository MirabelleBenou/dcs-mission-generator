/**
 * The aircraft that serve the others, a radar aircraft or a tanker: where it goes round, how high and how fast, how it is called and heard,
 * and who can take fuel from it. It is read from the mission as it is, whoever made it; nothing is written here.
 *
 * @typedef {'awacs' | 'tanker'} SupportKind
 * @typedef {{ x: number, y: number }} Place
 * @typedef {{ pattern: 'raceTrack' | 'circle' | 'loop', index: number, from: Place, to: Place | null, headingDeg: number | null,
 *   lengthM: number | null, altM: number, speedKmh: number }} Circuit  `index`: the point of the route where it begins; `loop`: no orbit,
 *   but a route that comes back to one of its points; `to` is null for a circle, and for a loop of more than two points
 * @typedef {{ kind: SupportKind, type: string, circuit: Circuit | null, mhz: number | null, modulation: 'AM' | 'FM', callsign: string,
 *   tacan: { channel: number, band: 'X' | 'Y', callsign?: string } | null, hasTacan: boolean, dataLink: boolean | null,
 *   linkNumber: string | null, immortal: boolean,
 *   invisible: boolean, escortIds: number[] }} Support  `dataLink`: null for a type that has none;
 *   `linkNumber`: that of Link 16, for a type that the DCS editor gives one
 */
import { deedOf, entriesOf } from './entries.js';
import { distance, headingTo } from './geo.js';
import { KMH } from './kinds.js';
import { get, list } from './lua.js';
import { numberOf } from './datalink.js';
import { countryHas, countryInfo, typeInfo } from './tables.js';
import { clock, countriesOfSides, groups, tasksAt } from './views.js';
import { indexOf } from './walk.js';

export const SUPPORT_KINDS = ['awacs', 'tanker'];
const TASKS = { AWACS: 'awacs', Refueling: 'tanker' };
const KNOT_KMH = 1.852;

// ---------------------------------------------------------------- the speed that a crew reads

const SEA_PA = 101325,
  SOUND_AT_SEA = 340.294,
  STRATOSPHERE_M = 11000;

/** The air of the standard day at this height: its pressure, and the speed of sound in it. */
function airAt(altM) {
  const h = Math.min(Math.max(altM, 0), STRATOSPHERE_M);
  return { pa: SEA_PA * (1 - 2.25577e-5 * h) ** 5.25588, sound: Math.sqrt(1.4 * 287.053 * (288.15 - 0.0065 * h)) };
}

/** The indicated speed in knots of a true speed in km/h, at a height: that of the file is the true one. */
export function indicatedKt(speedKmh, altM) {
  const { pa, sound } = airAt(altM),
    push = pa * ((1 + 0.2 * (speedKmh / KMH / sound) ** 2) ** 3.5 - 1);
  return (SOUND_AT_SEA * Math.sqrt(5 * ((push / SEA_PA + 1) ** (2 / 7) - 1)) * KMH) / KNOT_KMH;
}

/** The true speed in km/h of an indicated one in knots. */
export function trueKmh(knots, altM) {
  const { pa, sound } = airAt(altM),
    push = SEA_PA * ((1 + 0.2 * ((knots * KNOT_KMH) / KMH / SOUND_AT_SEA) ** 2) ** 3.5 - 1);
  return sound * Math.sqrt(5 * ((push / pa + 1) ** (2 / 7) - 1)) * KMH;
}

// ---------------------------------------------------------------- the types

/** What we know of a type that serves the others, or null. */
export const postOf = ({ airSupport: { posts } }, type) => (Object.hasOwn(posts, type) ? posts[type] : null);

/** Has it a beacon of its own that others find it by? A tanker alone, as the DCS editor has it. */
export function hasTacan(tables, type) {
  const info = typeInfo(tables, 'plane', type);
  return Boolean(info?.beacon) && info.callsigns === 'tanker';
}

/** Is it one that such a country usually has? DCS gives most of them to nearly every one. */
function isUsualIn({ countries: { sides } }, { of }, country) {
  const isEastern = [sides.coldWar.red, sides.modern.red].some((names) => names.includes(country));
  return of === 'west' ? !isEastern : of === 'east' ? isEastern : of === country;
}

/**
 * The aircraft that a side can have for this, with the country that owns each: first those that such a country usually has, and among them
 * those of the year, which is that of the mission unless another one is said.
 * @returns {{ type: string, country: string, isUsual: boolean, inYear: boolean }[]}
 */
export function supportTypes({ state, tables }, { side, kind, country, year = Number(clock(state).date.slice(0, 4)) }) {
  const ids = countriesOfSides(state)[side] ?? [],
    all = groups(state).filter((group) => group.side === side),
    usual = tables.countries.sides.coldWar[side] ?? [],
    isNation = (name) => !name.startsWith('CJTF'), // that one has every type there is
    rank = (name) => (isNation(name) ? (usual.includes(name) ? usual.indexOf(name) : usual.length) : usual.length + 1),
    present = (name) => all.filter((group) => group.country === name).length;
  const names = Object.keys(tables.countries.countries)
    .filter((name) => (country === undefined ? ids.includes(countryInfo(tables, name).id) : name === country))
    .sort((a, b) => present(b) - present(a) || rank(a) - rank(b));
  const found = Object.entries(tables.airSupport.posts).flatMap(([type, post]) => {
    const owners = post.role === kind ? names.filter((name) => countryHas(tables, name, 'plane', type)) : [],
      owner = owners.find((name) => isUsualIn(tables, post, name)),
      { years: [from, until] } = post;
    if (!owners.length) return [];
    return [{ type, country: owner ?? owners[0], isUsual: owner !== undefined, inYear: from <= year && (until === null || year <= until) }];
  });
  const order = ({ isUsual, inYear }) => (isUsual ? 0 : 2) + (inYear ? 0 : 1);
  return found.sort((a, b) => order(a) - order(b));
}

/**
 * Those alone that nobody has to be surprised by: of such a country, and of the year. The generator takes no other.
 * @returns {{ types: ReturnType<typeof supportTypes>, lacks: 'NOBODY_HAS_ONE' | 'NOT_IN_SERVICE' | null }}  `lacks`: why there is none
 */
export function typesInService(ctx, wanted) {
  const usual = supportTypes(ctx, wanted).filter(({ isUsual }) => isUsual),
    types = usual.filter(({ inYear }) => inYear);
  return { types, lacks: types.length ? null : usual.length ? 'NOT_IN_SERVICE' : 'NOBODY_HAS_ONE' };
}

/**
 * The same for whoever asks for one all the same: when the year has none, those of the nearest year. DCS lets anybody put them.
 * @returns {ReturnType<typeof typesInService> & { years: [number, number | null] | null }}  `years`: theirs, when they are of another time
 */
export function typesNearest(ctx, wanted) {
  const found = typesInService(ctx, wanted);
  if (found.lacks !== 'NOT_IN_SERVICE') return { ...found, years: null };
  const yearsOf = ({ type }) => postOf(ctx.tables, type).years,
    gapOf = (one) => Math.max(yearsOf(one)[0] - wanted.year, wanted.year - (yearsOf(one)[1] ?? wanted.year)),
    usual = supportTypes(ctx, wanted).filter(({ isUsual }) => isUsual).sort((a, b) => gapOf(a) - gapOf(b)),
    types = usual.filter((one) => gapOf(one) === gapOf(usual[0]));
  return { types, lacks: null, years: yearsOf(types[0]) };
}

// ---------------------------------------------------------------- what is there

const isPlane = ({ category }) => category === 'plane';

/** What a group serves the others as, or null: what its flight is for, or what it is told at a point. */
export function supportKind(state, group) {
  if (!isPlane(group) || group.dead || !group.units.length) return null;
  if (TASKS[group.task]) return TASKS[group.task];
  const told = group.route.flatMap((point, index) => (point.tasks ? tasksAt(state, group.id, index) : []));
  return SUPPORT_KINDS.find((kind) => told.some(({ task, enabled }) => task === kind && enabled)) ?? null;
}

/** All those of a side, or of every side. */
export const supports = (state, side = null) =>
  groups(state).filter((group) => (side === null || group.side === side) && supportKind(state, group));

function ofEnds(from, to) {
  if (!to) return { from, to: null, headingDeg: null, lengthM: null };
  return { from, to, headingDeg: headingTo(from, to), lengthM: distance(from, to) };
}
const spot = ({ x, y }) => ({ x, y });

/** Where it goes round: its first orbit, else the way that it takes again and again. @returns {Circuit | null} */
export function circuitOf(state, { id, route }) {
  const told = route.map((point, index) => (point.tasks ? tasksAt(state, id, index).filter(({ enabled }) => enabled) : [])),
    index = told.findIndex((entries) => entries.some(({ task }) => task === 'orbit'));
  if (index >= 0) {
    const { params } = told[index].find(({ task }) => task === 'orbit'),
      { altM, speedKmh } = route[index],
      next = params.pattern === 'raceTrack' ? route[index + 1] : undefined;
    const level = { altM: params.altM ?? altM, speedKmh: params.speedKmh ?? speedKmh };
    return { pattern: next ? 'raceTrack' : 'circle', index, ...ofEnds(spot(route[index]), next ? spot(next) : null), ...level };
  }
  const last = told.findLastIndex((entries, i) => entries.some(({ task, params }) => task === 'switchWaypoint' && params.toIndex < i));
  if (last < 0) return null;
  const { toIndex } = told[last].find(({ task }) => task === 'switchWaypoint').params,
    { altM, speedKmh } = route[toIndex],
    end = toIndex + 1 === last ? spot(route[last]) : null;
  return { pattern: 'loop', index: toIndex, ...ofEnds(spot(route[toIndex]), end), altM, speedKmh };
}

const pointsOf = (state, id) => list(get(indexOf(state.docs.mission.root).groups.get(id).table, 'route', 'points'));

/** Where a flight is told this command of DCS: `{ index, at }`, the point and the place in its list, or null. */
export function commandAt(state, groupId, dcsId) {
  const points = pointsOf(state, groupId);
  for (let index = 0; index < points.length; index++) {
    const at = entriesOf(points[index]).findIndex((entry) => deedOf(entry).id === dcsId && get(entry, 'enabled') !== false);
    if (at >= 0) return { index, at };
  }
  return null;
}

/** The parameters of this command, or null when the flight is not told it. */
function toldOf(state, groupId, dcsId) {
  const found = commandAt(state, groupId, dcsId);
  return found && deedOf(entriesOf(pointsOf(state, groupId)[found.index])[found.at]).params;
}

/** The flights that go with it, to protect it. */
const escortsOf = (state, { id, side }) => groups(state)
  .filter((other) => other.side === side && other.id !== id && isPlane(other) && !other.dead)
  .filter((other) => other.route.some((point, index) => point.tasks && tasksAt(state, other.id, index)
    .some(({ task, params, enabled }) => task === 'escort' && enabled && params.targetId === id)))
  .map((other) => other.id);

/** « Texaco 1 »: a flight by its name and its number, or the number of its first aircraft. */
export function calledAs({ units: [{ callsign }] }) {
  const [, name, number] = /^(.*?\D)(\d{1,3})\d$/.exec(callsign ?? '') ?? [];
  return name ? `${name} ${number}` : (callsign ?? '');
}

/** @returns {Support | null}  null for a flight that serves nobody */
export function supportOf({ state, tables }, group) {
  const kind = supportKind(state, group);
  if (!kind) return null;
  const [{ type }] = group.units,
    { table } = indexOf(state.docs.mission.root).groups.get(group.id),
    beacon = toldOf(state, group.id, 'ActivateBeacon'),
    link = toldOf(state, group.id, 'EPLRS'),
    called = get(beacon, 'callsign');
  return {
    kind,
    type,
    circuit: circuitOf(state, group),
    mhz: group.frequencyMhz,
    modulation: get(table, 'modulation') === 1 ? 'FM' : 'AM',
    callsign: calledAs(group),
    tacan: beacon && { channel: get(beacon, 'channel'), band: get(beacon, 'modeChannel'), ...(called && { callsign: called }) },
    hasTacan: hasTacan(tables, type),
    linkNumber: numberOf(get(table, 'units', 1)) ?? null,
    dataLink: typeInfo(tables, 'plane', type)?.dataLink || link ? get(link, 'value') === true : null,
    immortal: group.orders.immortal === true,
    invisible: group.orders.invisible === true,
    escortIds: escortsOf(state, group),
  };
}

