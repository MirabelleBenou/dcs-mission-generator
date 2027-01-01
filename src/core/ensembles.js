/**
 * An ensemble: several groups, buildings, pads, zones and drawings of the map, kept as one thing, each where it stands beside the others.
 * It is kept on the shelf and in the file of the templates (templates-own.js). Pure: who keeps it is for the caller to say.
 *
 * Places are metres from the middle, `ahead` and `right` of the front: that of an ensemble of the map is the north that it had.
 *
 * @typedef {{ ahead: number, right: number }} Spot
 * @typedef {Spot & { type: string, headingDeg: number, skill?: string, livery?: string, dead?: boolean,
 *   look?: import('./looks.js').Look }} EnsembleUnit
 * @typedef {{ category: 'vehicle'|'static'|'ship', name: string, site: number, of: 'own'|'foe'|'neutrals', units: EnsembleUnit[],
 *   route?: (Spot & { name?: string, speedKmh: number, formation?: string })[], orders?: object, late?: boolean, settings?: object,
 *   radio?: { callsignId: number, mhz: number }, template?: { id: string, level: string, points: number },
 *   told?: import('./ensemble-told.js').Told }} EnsembleGroup
 *   `site`: those that have the same number stay together; `settings`: by the names of `set_group`; `of`: of the side that the ensemble is
 *   given to, or of the other one
 * @typedef {Spot & { name: string, radiusM: number, corners?: Spot[], color?: string, hidden?: boolean,
 *   properties?: Object<string, string> }} EnsembleZone
 * @typedef {{ name: string, to: 'own'|'foe'|'all'|'nobody'|null, items: object[] }} EnsembleLayer  drawings: src/export/drawn_kept.js
 * @typedef {{ id: string, kind: 'ensemble', name: string, side: 'blue'|'red'|'neutrals', groups: EnsembleGroup[], zones: EnsembleZone[],
 *   drawings: EnsembleLayer[] }} Ensemble  `side`: that of most of its groups, when it was kept
 */
import { get, list } from './lua.js';
import { findGroup, findUnit, findZone } from './edit.js';
import { distance, normalDeg, offset } from './geo.js';
import { AI_SKILLS, ORDERS, TITLE } from './ops/define.js';
import { isServiceTruck } from './pad-trucks.js';
import { GROUP_KEYS, setGroup } from './ops/groups.js';
import { ON_ROAD, isAircraft } from './kinds.js';
import { LOOK } from './looks.js';
import { MAX_VEHICLES } from './layout.js';
import { siteKey } from './locks.js';
import { stockView } from './stocks.js';
import { Refusal } from './refusal.js';
import { MARCH_FORMATIONS, USUAL } from './route.js';
import { problemWith } from './schema.js';
import { typeInfo } from './tables.js';
import { TOLD, isTellable, toldAt } from './ensemble-told.js';
import { ownZones, ownerOf, waitsForSentence } from './triggers/ours.js';
import { groups as allGroups, tasksAt, zones as allZones } from './views.js';

export const KIND = 'ensemble';
/** From the middle to the furthest unit, and to the furthest point of a route. */
export const FURTHEST_M = 10000;
const FURTHEST_POINT_M = 2000000;                // a route may cross the map that it comes from
export const MOST_UNITS = 400;
const MOST_THREAT = 10000;                       // ours have less than a hundredth of it
const MOST_ZONES = 200, MOST_LAYERS = 50, MOST_ITEMS = 2000, MOST_POINTS = 200;
const ON_PAD_M = 30, TRUCKS_M = 150;           // what stands on a pad goes with it, and so do the trucks without which it gives nothing
const KEPT = ['vehicle', 'static', 'ship'];
/** What a group is besides its units, its orders and its route: a static takes those that hide it. */
const HIDES = ['hiddenOnMap', 'hiddenOnMfd', 'hiddenOnPlanner'], SETTINGS = [...HIDES, 'visibleBefore', 'spawnChancePct'];

// ---- the form, for what comes from a file

const shape = (required, properties) => ({ type: 'object', properties, required, additionalProperties: false });
/** As `set_group` takes them. */
export const GROUP_SETTINGS = shape([], Object.fromEntries(SETTINGS.map(name => [name, setGroup.input.properties[name]])));
const METRES = { type: 'number', minimum: -FURTHEST_M, maximum: FURTHEST_M };
const FAR = { type: 'number', minimum: -FURTHEST_POINT_M, maximum: FURTHEST_POINT_M };
const WORD = { ...TITLE, minLength: 1 }, YES = { type: 'boolean' };
const SPOT = { ahead: METRES, right: METRES };
const UNIT = shape(['type', 'ahead', 'right', 'headingDeg'], { ...SPOT, type: WORD, headingDeg: { type: 'number' },
  skill: { enum: AI_SKILLS }, livery: WORD, dead: YES, look: LOOK });
const POINT = shape(['ahead', 'right', 'speedKmh'], { ahead: FAR, right: FAR, name: TITLE, speedKmh: { type: 'number', minimum: 1 },
  formation: { enum: MARCH_FORMATIONS } });
const GROUP = shape(['category', 'name', 'site', 'of', 'units'], { category: { enum: KEPT }, name: WORD, site: { type: 'integer' },
  of: { enum: ['own', 'foe', 'neutrals'] }, units: { type: 'array', minItems: 1, maxItems: MAX_VEHICLES, items: UNIT },
  route: { type: 'array', minItems: 1, maxItems: MOST_POINTS, items: POINT }, orders: ORDERS, late: YES,
  settings: GROUP_SETTINGS,
  radio: shape(['callsignId', 'mhz'], { callsignId: { type: 'integer', minimum: 1 }, mhz: { type: 'number', minimum: 1, maximum: 1000 } }),
  template: shape(['id', 'level', 'points'], { id: WORD, level: { enum: ['easy', 'normal', 'hard'] },
    points: { type: 'number', minimum: 0, maximum: MOST_THREAT } }), told: TOLD });
const ZONE = shape(['ahead', 'right', 'name', 'radiusM'], { ahead: FAR, right: FAR, name: WORD, radiusM: { type: 'number', minimum: 0 },
  corners: { type: 'array', minItems: 4, maxItems: 4, items: shape(['ahead', 'right'], { ahead: FAR, right: FAR }) },
  color: { type: 'string', pattern: '^#[0-9a-f]{8}$' }, hidden: YES,
  properties: { type: 'object', additionalProperties: { type: 'string' } } });
const LAYER = shape(['name', 'to', 'items'], { name: TITLE, to: { enum: ['own', 'foe', 'all', 'nobody', null] },
  items: { type: 'array', minItems: 1, maxItems: MOST_ITEMS, items: { type: 'object' } } });
const ENSEMBLE = shape(['id', 'kind', 'name', 'side', 'groups', 'zones', 'drawings'], {
  id: { type: 'string', pattern: '^own-' }, kind: { enum: [KIND] }, name: { type: 'string', pattern: '\\S' },
  side: { enum: ['blue', 'red', 'neutrals'] }, groups: { type: 'array', maxItems: MOST_UNITS, items: GROUP },
  zones: { type: 'array', maxItems: MOST_ZONES, items: ZONE }, drawings: { type: 'array', maxItems: MOST_LAYERS, items: LAYER } });

export const isEnsemble = thing => thing?.kind === KIND;
/** What is wrong with one that comes from outside, or null. */
export const problemOfEnsemble = ensemble => problemWith(ENSEMBLE, ensemble);

/**
 * Refuses what could not be kept or placed: BAD_TEMPLATE, UNKNOWN_TYPE, UNKNOWN_SHAPE, ENSEMBLE_FULL, EMPTY_ENSEMBLE.
 * @param {Ensemble} ensemble @returns {Ensemble}  the same
 */
export function requireEnsemble(ensemble, tables) {
  const problem = problemOfEnsemble(ensemble);
  if (problem) throw new Refusal('BAD_TEMPLATE', { field: problem.params.field });
  for (const { category, units, told } of ensemble.groups) {
    const strange = units.find(unit => !isKnown(tables, category, unit));
    if (strange) throw new Refusal(category === 'static' ? 'UNKNOWN_SHAPE' : 'UNKNOWN_TYPE', { type: strange.type });
    if (category === 'static' && units.length > 1) throw new Refusal('BAD_TEMPLATE', { field: 'units' });
    if (told && (category === 'static' || !isTellable(told, category))) throw new Refusal('BAD_TEMPLATE', { field: 'told' });
  }
  const { groups, zones, drawings } = ensemble;
  if (unitsIn(ensemble) > MOST_UNITS) throw new Refusal('ENSEMBLE_FULL', { n: MOST_UNITS });
  if (!groups.length && !zones.length && !drawings.length) throw new Refusal('EMPTY_ENSEMBLE');
  return ensemble;
}

/** Can this unit be put again? A static that our tables do not know says itself how DCS draws it. */
function isKnown(tables, category, { type, look }) {
  if (category !== 'static') return Boolean(typeInfo(tables, category, type));
  return Boolean(look) || ['static', 'plane', 'helicopter'].some(kind => typeInfo(tables, kind, type));
}

const unitsIn = ({ groups }) => groups.reduce((sum, { units }) => sum + units.length, 0);
/** How much there is in it: what the page says in a line. */
export const countsOf = ensemble => ({ groups: ensemble.groups.length, units: unitsIn(ensemble), zones: ensemble.zones.length,
  drawings: ensemble.drawings.reduce((sum, { items }) => sum + items.length, 0) });

// ---- what a place of the map gives

/**
 * Who would go in an ensemble, among these groups, and why the others do not.
 * @param {import('./state.js').State} state @param {number[]} groupIds
 * @returns {{ groups: import('./views.js').GroupView[], flights: number, linked: number, unknown: string[], tasks: number,
 *   starts: number, arrivals: number, stocks: number }}
 *   `flights`: aircraft that fly; `linked`: what stands on a ship; `unknown`: types that DCS would not take from us; `tasks`: the groups
 *   that go in without what they were told on their way; `starts`: those that go in without a part of what they were told at their start;
 *   `arrivals`: those that a sentence makes appear where men get off; `stocks`: the pads and the depots whose stock was counted, and will
 *   be full
 */
export function goesIn(state, tables, groupIds) {
  const wanted = new Set(groupIds), taken = [], unknown = new Set();
  const left = { flights: 0, linked: 0, tasks: 0, starts: 0, arrivals: 0, stocks: 0 };
  for (const group of allGroups(state)) {
    if (!wanted.has(group.id)) continue;
    const { category, units, route } = group;
    const stranger = KEPT.includes(category) && units.find(unit => !isKnown(tables, category, unit));
    if (isAircraft(category)) left.flights += 1;
    else if (units.some(unit => unit.linkedTo !== null)) left.linked += 1;
    else if (ownerOf(state, tables, group.id)) left.arrivals += 1;
    else if (stranger || !KEPT.includes(category) || !units.length) unknown.add(stranger?.type ?? category);
    else {
      taken.push(group);
      if (route.some((point, i) => i > 0 && tasksAt(state, group.id, i).length)) left.tasks += 1;
      if (category !== 'static' && !toldAt(state, group, fromHere(group)).isWhole) left.starts += 1;
      if (category === 'static' && isCounted(state, units[0].id)) left.stocks += 1;
    }
  }
  return { groups: taken, ...left, unknown: [...unknown] };
}

const fromHere = here => ({ x, y }) => ({ ahead: x - here.x, right: y - here.y });

/** Has this pad, or this depot, a stock with limits? */
const isCounted = (state, unitId) => stockView(get(state.docs.warehouses?.root, 'warehouses', unitId))?.unlimited === false;

/** What a circle of the map holds: the groups whose place is in it, and the zones that are whole in it, but for those of the triggers. */
export function within(state, tables, { x, y, radiusM }) {
  const isIn = (place, more = 0) => distance(place, { x, y }) + more <= radiusM, ours = ownZones(state, tables);
  const targets = new Set(state.meta.targets.map(({ zoneId }) => zoneId));
  const zones = allZones(state).filter(({ id, linkedTo, ...zone }) => linkedTo === null && !ours.has(id) && !targets.has(id)
    && (zone.corners ? zone.corners.every(corner => isIn(corner)) : isIn(zone, zone.radiusM)));
  return { groupIds: allGroups(state).filter(group => isIn(group)).map(({ id }) => id), zoneIds: zones.map(({ id }) => id) };
}

/** The middle of the box around these places, to the metre. */
export function middleOfBox(places) {
  const middle = axis => {
    const all = places.map(place => place[axis]);
    return Math.round((Math.min(...all) + Math.max(...all)) / 2);
  };
  return { x: middle('x'), y: middle('y') };
}

const OTHER = { blue: 'red', red: 'blue' };
/** The side of most of them; neutral only when nobody takes a side. */
function sideOfMost(groups) {
  const of = side => groups.filter(group => group.side === side).length, [blue, red] = [of('blue'), of('red')];
  if (!blue && !red) return groups.length ? 'neutrals' : 'red';
  return blue > red ? 'blue' : 'red';
}
/** Whose a thing is, for one that goes to this side: the same word turns back into a side when it is placed (`sideFor`). */
const ofSide = (side, main) => (side === main ? 'own' : side === OTHER[main] ? 'foe' : 'neutrals');
/** @param {'own'|'foe'|'neutrals'} of @param {'blue'|'red'|'neutrals'} side  the one that the ensemble is given to */
export const sideFor = (of, side) => (of === 'own' ? side : of === 'foe' ? OTHER[side] ?? 'red' : 'neutrals');

/**
 * An ensemble from what stands on the map. Refused: TOO_WIDE, and as in `requireEnsemble`.
 * @param {import('./state.js').State} state
 * @param {{ id: string, name: string, groups: import('./views.js').GroupView[], zoneIds?: number[], middle: { x: number, y: number },
 *   drawings?: { name: string, to: 'blue'|'red'|'all'|'nobody'|null, items: object[] }[] }} what  `groups`: from `goesIn`; `drawings`:
 *   their items from `middle` already, as src/export/drawn_kept.js gives them
 * @returns {Ensemble}
 */
export function ensembleOf(state, tables, { id, name, groups, zoneIds = [], middle, drawings = [] }) {
  const side = sideOfMost(groups), from = ({ x, y }) => ({ ahead: round(x - middle.x), right: round(y - middle.y) });
  if (groups.some(({ units }) => units.some(unit => distance(unit, middle) > FURTHEST_M))) {
    throw new Refusal('TOO_WIDE', { distanceM: 2 * FURTHEST_M });
  }
  const sites = sitesOf(state, groups), zones = allZones(state).filter(zone => zoneIds.includes(zone.id));
  // who sees a layer turns with the side, as the groups do; where nobody takes one, it waits to be said again
  const whose = to => (to !== 'blue' && to !== 'red' ? to : side === 'neutrals' ? null : ofSide(to, side));
  return requireEnsemble({ id, kind: KIND, name, side,
    groups: groups.flatMap((group, i) => oneByOne(keptGroup(state, tables, group, { site: sites[i], of: ofSide(group.side, side), from }))),
    zones: zones.map(zone => keptZone(state, zone, from)), drawings: drawings.map(layer => ({ ...layer, to: whose(layer.to) })) }, tables);
}

const round = metres => Math.round(metres * 10) / 10;

/** Each static is a group of its own: a file may have several in one. */
const oneByOne = group => (group.category === 'static' ? group.units.map(unit => ({ ...group, units: [unit] })) : [group]);

function keptGroup(state, tables, group, { site, of, from }) {
  const { category, name, units, orders, lateActivation, meta } = group, isStatic = category === 'static';
  const route = isStatic ? [] : group.route.slice(1).map(point => keptPoint(point, category, from));
  const radio = isStatic && units[0].kind === 'Heliports' && radioOfPad(state, units[0].id);
  const settings = settingsOf(findGroup(state, group.id).table, isStatic ? HIDES : SETTINGS);
  const isOurs = meta?.template && LEVEL_NAMES.includes(meta.level), told = isStatic ? {} : toldAt(state, group, from).told;
  // the sentence that calls it stays behind: it is there from the start, as a copy of it would be
  const isLate = lateActivation && !waitsForSentence({ tables }, state, group.id);
  return { category, name, site, of,
    units: units.map(({ type, headingDeg, skill, livery, look, ...unit }) => ({ type, ...from(unit),
      headingDeg: round(normalDeg(headingDeg)) % 360, ...(!isStatic && AI_SKILLS.includes(skill) && { skill }), ...(livery && { livery }),
      ...(isStatic && group.dead && { dead: true }), ...(isStatic && look && isOwnLook(tables, type) && { look }) })),
    ...(route.length && { route }), ...(Object.keys(orders).length && { orders: { ...orders } }), ...(isLate && { late: true }),
    ...(Object.keys(settings).length && { settings }), ...(radio && { radio }),
    ...(Object.keys(told).length && { told }),
    ...(isOurs && { template: { id: meta.template, level: meta.level, points: meta.threatPoints ?? 0 } }) };
}

/** Is there more in the look of a static than our tables say? Of a type that they do not know, all of it; of a crate, what it weighs. */
const isOwnLook = (tables, type) => !isKnown(tables, 'static', { type }) || typeInfo(tables, 'static', type)?.massKg !== undefined;

/** The settings that somebody chose, by their name in `set_group`: what DCS does by itself is not said. */
function settingsOf(table, names) {
  const said = names.map(name => [name, get(table, GROUP_KEYS[name].key)]).filter(([name, value]) => value !== undefined && value !== false
    && !(name === 'spawnChancePct' && value === 100) && !problemWith(GROUP_SETTINGS.properties[name], value));
  return Object.fromEntries(said);
}
const LEVEL_NAMES = ['easy', 'normal', 'hard'];

/** A point of a route, without its hour: that one belongs to the mission that it comes from. */
function keptPoint({ name, speedKmh, formation, ...point }, category, from) {
  const { maxKmh, speedKmh: usual } = USUAL[category];
  return { ...from(point), ...(name && { name }), speedKmh: Math.min(maxKmh, speedKmh >= 1 ? Math.round(speedKmh * 10) / 10 : usual),
    ...(category === 'vehicle' && { formation: MARCH_FORMATIONS.includes(formation) ? formation : 'Off Road' }) };
}

function radioOfPad(state, unitId) {
  const unit = list(get(findUnit(state, unitId).table, 'units')).find(one => get(one, 'unitId') === unitId);
  const callsignId = Number(get(unit, 'heliport_callsign_id')), mhz = Number(get(unit, 'heliport_frequency'));
  return Number.isInteger(callsignId) && callsignId > 0 && mhz >= 1 && mhz <= 1000 ? { callsignId, mhz } : null;
}

const hex = share => Math.round(Math.min(1, Math.max(0, Number(share) || 0)) * 255).toString(16).padStart(2, '0');

function keptZone(state, { id, name, radiusM, corners, hidden, ...zone }, from) {
  const table = findZone(state, id), colour = list(get(table, 'color'));
  const said = list(get(table, 'properties')).map(one => [get(one, 'key'), get(one, 'value')])
    .filter(pair => pair.every(text => typeof text === 'string') && pair[0]);
  return { ...from(zone), name, radiusM: round(radiusM), ...(corners?.length === 4 && { corners: corners.map(from) }),
    ...(colour.length === 4 && { color: `#${colour.map(hex).join('')}` }), ...(hidden && { hidden: true }),
    ...(said.length > 0 && { properties: Object.fromEntries(said) }) };
}

/**
 * Which of these groups stay together, as a number for each: those of a site, what stands on a pad, and the trucks beside it.
 * @param {import('./views.js').GroupView[]} groups @returns {number[]}
 */
function sitesOf(state, groups) {
  const keys = groups.map(({ id }) => siteKey(state.meta.groups, id));
  const join = (a, b) => keys.forEach((key, i) => { if (key === b) keys[i] = a; });
  groups.forEach((pad, at) => {
    if (pad.units[0].kind !== 'Heliports') return;
    groups.forEach((group, i) => {
      const reachM = group.category === 'vehicle' && group.units.some(({ type }) => isServiceTruck(type)) ? TRUCKS_M : ON_PAD_M;
      if (i !== at && group.units.some(unit => distance(unit, pad.units[0]) <= reachM)) join(keys[at], keys[i]);
    });
  });
  const known = [...new Set(keys)];
  return keys.map(key => known.indexOf(key));
}

// ---- put somewhere

/** Where a place of an ensemble falls. @param {{ x: number, y: number, headingDeg: number }} at */
export const placeAt = (at, { ahead, right }) => {
  const { x, y } = offset(at, at.headingDeg, ahead, right);
  return { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
};
export const headingAt = (at, { headingDeg }) => Math.round(normalDeg(at.headingDeg + headingDeg) * 100) / 100;
export const isOnRoad = ({ route }) => route?.[0].formation === ON_ROAD;
