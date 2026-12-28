/**
 * What goes from a mission into its training. It is taken one thing at a time into a new mission: whatever is not named here stays behind,
 * and what nobody thought of too.
 */

import { blankMission } from '../core/blank.js';
import { entriesOf, withEntries } from '../core/entries.js';
import { distance } from '../core/geo.js';
import { fromJS, get, isTable, keys, list, relist, removeIn, setIn } from '../core/lua.js';
import { mentions } from '../core/mentions.js';
import { runOperation } from '../core/ops/registry.js';
import { textOfScript } from '../core/scripts.js';
import { withMeta, withRoot } from '../core/state.js';
import { putRules, rulesOf } from '../core/triggers/lists.js';
import { NOTES_FILE, notesOf, withNotes } from '../core/triggers/notes.js';
import { sentencesOf } from '../core/triggers/ours.js';
import { SCRIPTS } from '../core/triggers/sentences.js';
import { RESOURCE_FOLDER, fileOfKey } from '../core/triggers/texts.js';
import { scriptsOf, textOfUserScript } from '../core/triggers/user-scripts.js';
import { airbaseSides, clock, drawings, groups, startsFrom, tasksAt, zones } from '../core/views.js';
import { indexOf } from '../core/walk.js';

const isDrawn = ({ meta }) => meta?.source === 'generated';
const isAircraft = ({ category }) => category === 'plane' || category === 'helicopter';

/** What the mission itself is made of, whoever the enemy is: taken as it is. */
const FRAME = ['version', 'currentKey', 'weather', 'coalitions', 'requiredModules', 'forcedOptions', 'groundControl'];
/** The triggers of the file, with what they lean on. */
const TRIGGERS = ['trig', 'trigrules', 'goals', 'result', 'failures'];
/** A flight takes its aircraft, its place and its radios: no route, no point of an instrument, no text. */
const OF_A_FLIGHT = ['groupId', 'name', 'x', 'y', 'task', 'taskSelected', 'modulation', 'frequency', 'communication', 'uncontrolled', 'radioSet',
  'hidden', 'lateActivation', 'uncontrollable'];
const OF_AN_AIRCRAFT = ['unitId', 'name', 'type', 'skill', 'x', 'y', 'heading', 'psi', 'alt', 'alt_type', 'speed', 'parking', 'parking_id',
  'onboard_num', 'callsign', 'livery_id', 'hardpoint_racks', 'payload', 'Radio', 'AddPropAircraft', 'datalinks', 'dataLinks', 'ropeLength'];
const OF_A_START = ['x', 'y', 'alt', 'alt_type', 'type', 'action', 'speed', 'speed_locked', 'airdromeId', 'helipadId', 'linkUnit',
  'grassAirfieldId', 'formation_template'];
/** What the notes say of a group that stays: not why the draw had put it there. */
const OF_THE_NOTES = ['source', 'role', 'template', 'level', 'threatPoints', 'formation', 'spacingM', 'set', 'touched'];
/** This close to a pad, a flight starts from it. */
const AT_PAD_M = 1000;

const only = (table, names) => fromJS(Object.fromEntries(names.map((name) => [name, get(table, name)])));
/** Those of these fields that it has. */
export const pick = (object, names) => Object.fromEntries(names.filter((name) => object[name] !== undefined).map((name) => [name, object[name]]));

/**
 * @typedef {object} Flight one that the training is drawn for
 * @property {number} groupId
 * @property {string|null} role that it had in a team
 * @property {'players'|'ai'} crew
 * @property {number|undefined} airfieldId where it starts, and stays
 * @property {boolean} isFromPad it started from a pad that goes away
 *
 * @param {import('../core/state.js').State} state a mission that was drawn
 * @param {{ terrain: object, tables: object }} context
 * @returns {{ state: object, flights: Flight[], restore: (state: object) => object, gone: string[], stays: object, left: object }}
 *   state: a new mission that only holds what stays; restore: gives the flights their notes back, once it is drawn; gone: the names that
 *   nobody must read any more; stays, left: what to say, see `trainingFrom`
 */
export function carried(state, { terrain, tables }) {
  const { order, summary } = state.meta.generator;
  const all = groups(state);
  const ours = all.filter((g) => isAircraft(g) && g.side === order.side
    && (g.players > 0 || (isDrawn(g) && g.meta.role === 'flight')));
  const drawn = all.filter((g) => isDrawn(g) && !ours.includes(g));
  const targets = state.meta.targets.filter((t) => t.source === 'generated');
  const gone = namesOf(state, drawn);
  const scripts = scriptsOf(state, tables);
  const told = scripts.filter(({ name }) => speaksOf(textOfUserScript(state, name), gone)).map(({ name }) => name);

  const pads = drawn.filter((g) => g.category === 'static' && g.meta.slot === 'farp');
  const flights = ours.map((g) => flightOf(g, { summary, pads })).sort((a, b) => a.slot.localeCompare(b.slot) || a.groupId - b.groupId);
  const bare = withoutDraw(state, { drawn, targets, told, summary, terrain, tables });
  const { state: silent, count: triggersGone } = withoutTold(bare, gone, tables);
  const made = assembled(silent, { flights, tables });

  const stays = groups(made).filter((g) => !flights.some((f) => f.groupId === g.id));
  const isOurs = ({ recipe }) => recipe !== SCRIPTS;
  return {
    state: made, flights, gone,
    restore: (next) => withMeta(next, { groups: { ...next.meta.groups, ...notesBack(next, state, flights) } }),
    stays: {
      groups: stays.map(({ name }) => name), zones: zones(made).length, scripts: scriptsOf(made, tables).map(({ name }) => name),
      triggers: rulesOf(made).length - (scriptsOf(made, tables).length ? placesOfScripts(made, tables) : 0),
    },
    left: {
      sentences: sentencesOf(state, tables).filter(isOurs).length - (summary?.signals?.length ?? 0),
      triggers: triggersGone, scripts: told, touched: drawn.filter((g) => g.meta.touched || g.meta.locked).length,
      drawings: drawings(state).length + (state.meta.drawings ?? []).reduce((sum, { items }) => sum + items.length, 0),
      files: state.files.filter(({ name }) => name !== NOTES_FILE && !made.files.some((f) => f.name === name)).length,
    },
  };
}

const placesOfScripts = (state, tables) => sentencesOf(state, tables).filter(({ recipe }) => recipe === SCRIPTS).flatMap((s) => s.places).length;

/** What the players of the training must not read. */
function namesOf(state, drawn) {
  const { summary } = state.meta.generator;
  const sites = drawn.map((g) => g.meta.site).filter(Boolean);
  const units = drawn.flatMap((g) => g.units.map((u) => u.name));
  return [...new Set([...drawn.map((g) => g.name), ...units, ...sites, ...(summary?.signals ?? []).map((s) => s.site)])].filter(Boolean);
}

const speaksOf = (text, names) => Boolean(text) && names.some((name) => mentions(text, name));

/** Where a flight is, what it did for the others, and whether it can stay there. */
function flightOf(group, { summary, pads }) {
  const { id, name, meta, players, route: [start] } = group;
  const part = summary?.package?.flights?.find((f) => f.name === name || (isDrawn(group) && f.slot === meta.slot));
  const isAtPad = pads.some((pad) => start?.padUnitId === pad.units[0].id || (!start?.airbaseId && distance(pad, group) < AT_PAD_M));
  return { groupId: id, slot: (isDrawn(group) && meta.slot) || '', role: part?.role ?? null, crew: players ? 'players' : 'ai',
    airfieldId: start?.airbaseId ?? undefined, isFromPad: isAtPad, isDrawn: isDrawn(group) };
}

/** The mission once the core has taken the draw away: what named it was told, and an airfield that was only lent is given back. */
function withoutDraw(state, { drawn, targets, told, summary, terrain, tables }) {
  const run = (from, op, input) => runOperation({ state: from, terrain, tables }, op, input).state;
  const sentences = sentencesOf(state, tables).filter(({ recipe }) => recipe !== SCRIPTS);
  const quiet = sentences.reduce((from, { id }) => run(from, 'delete_trigger', { sentenceId: id }), state);
  const unscripted = told.reduce((from, name) => run(from, 'remove_file', { name }), quiet);
  const refs = [...drawn.map(({ id }) => ({ kind: 'group', id })), ...targets.map(({ id }) => ({ kind: 'target', id }))];
  const bare = refs.length ? run(unscripted, 'delete_objects', { refs, evenIfReferenced: true }) : unscripted;
  const used = new Set(groups(bare).map(startsFrom)), sides = airbaseSides(bare);
  const lent = (summary?.airbases ?? []).filter(({ airbaseId, side }) => sides[airbaseId] === side && !used.has(airbaseId));
  return lent.reduce((from, { airbaseId }) => run(from, 'set_airbase', { airbaseId, side: 'neutrals' }), bare);
}

/** Every text that a table leads to: its own, those of its keys, and those of the scripts that it loads. */
function textsIn(state, value) {
  if (typeof value === 'string') {
    const file = fileOfKey(state, value), entry = file && state.files.find(({ name }) => name === RESOURCE_FOLDER + file);
    return [value, get(state.docs.dictionary?.root, value), entry && textOfScript(entry)].filter((text) => typeof text === 'string');
  }
  return isTable(value) ? keys(value).flatMap((key) => textsIn(state, get(value, key))) : [];
}

/** The mission without the triggers of the file that name something of the draw: a trigger is one thing, and goes as a whole. */
function withoutTold(state, names, tables) {
  const places = rulesOf(state).map((rule, i) => (textsIn(state, rule).some((text) => speaksOf(text, names)) ? i + 1 : 0)).filter(Boolean);
  return { count: places.length, state: places.reverse().reduce((from, place) => putRules(from, tables.triggerCatalog, [place], []), state) };
}

/** A new mission of the same day and place, with what stays of this one. */
function assembled(bare, { flights, tables }) {
  const { date, startS } = clock(bare), [Year, Month, Day] = date.split('-').map(Number);
  const fresh = blankMission(tables, { theatre: bare.theatre, date: { Year, Month, Day }, startS });
  const { root } = bare.docs.mission;
  const hasTriggers = rulesOf(bare).length > 0;
  let next = fresh.docs.mission.root;
  const take = (...path) => { if (get(root, ...path) !== undefined) next = setIn(next, path, get(root, ...path)); };
  [...FRAME, ...(hasTriggers ? TRIGGERS : [])].forEach((name) => take(name));
  ['blue', 'red', 'neutrals'].forEach((side) => take('coalition', side, 'country'));
  take('triggers', 'zones');
  const { groups: placements } = indexOf(root);
  flights.forEach((flight) => {
    const { path, table } = placements.get(flight.groupId);
    next = setIn(next, path, stripped(bare, flight, table));
  });
  const written = withRoot(fresh, 'mission', next);
  return withNotesOf(withDocs(written, bare, hasTriggers), bare, flights);
}

/** A flight on the ground with its engines off, and nothing to do yet. */
function stripped(state, { groupId, isFromPad }, table) {
  const unitOf = (unit) => only(unit, OF_AN_AIRCRAFT);
  const start = get(table, 'route', 'points', 1);
  const isHeld = tasksAt(state, groupId, 0).map(({ auto, option }) => auto || option !== null);
  const kept = entriesOf(start).filter((_, i) => isHeld[i]);
  const point = withEntries(fromJS({ ...Object.fromEntries(OF_A_START.map((name) => [name, get(start, name)])), name: '', ETA: 0, ETA_locked: true,
    task: { id: 'ComboTask', params: { tasks: {} } } }), kept, groupId);
  const free = isFromPad ? removeIn(removeIn(point, ['helipadId']), ['linkUnit']) : point;
  const units = get(table, 'units');
  return fromJS({ ...Object.fromEntries(OF_A_FLIGHT.map((name) => [name, get(table, name)])), start_time: 0, tasks: {},
    units: relist(units, list(units).map(unitOf)), route: { points: [free] } });
}

/** The stocks of what stays, the settings of the game, and the texts and the files that the triggers that stay ask for. */
function withDocs(state, bare, hasTriggers) {
  const { docs } = bare;
  let next = state;
  const airports = get(docs.warehouses?.root, 'airports');
  if (isTable(airports)) next = withRoot(next, 'warehouses', setIn(next.docs.warehouses.root, ['airports'], airports));
  const units = new Set(groups(next).flatMap((g) => g.units.map(({ id }) => id))), stocks = get(docs.warehouses?.root, 'warehouses');
  const own = isTable(stocks) ? keys(stocks).filter((id) => units.has(id)) : [];
  own.forEach((id) => { next = withRoot(next, 'warehouses', setIn(next.docs.warehouses.root, ['warehouses', id], get(stocks, id))); });
  const difficulty = get(docs.options?.root, 'difficulty');
  if (isTable(difficulty)) next = withRoot(next, 'options', setIn(next.docs.options.root, ['difficulty'], difficulty));
  if (!hasTriggers) return next;

  const named = keysIn(next.docs.mission.root);
  const files = [];
  named.forEach((key) => {
    const text = get(docs.dictionary?.root, key), file = get(docs.mapResource?.root, key);
    if (text !== undefined && get(next.docs.dictionary.root, key) === undefined) {
      next = withRoot(next, 'dictionary', setIn(next.docs.dictionary.root, [key], text));
    }
    if (file === undefined) return;
    next = withRoot(next, 'mapResource', setIn(next.docs.mapResource.root, [key], file));
    files.push(RESOURCE_FOLDER + file);
  });
  const entries = bare.files.filter(({ name }) => files.includes(name));
  return Object.freeze({ ...next, files: Object.freeze([...next.files, ...entries]) });
}

/** The keys of the dictionary and of the files that a mission still names. */
function keysIn(value, found = new Set()) {
  if (typeof value === 'string') (value.match(/\b(?:DictKey|ResKey)_\w+/g) ?? []).forEach((key) => found.add(key));
  if (isTable(value)) keys(value).forEach((key) => keysIn(get(value, key), found));
  return found;
}

/** Our notes of what stays, and nothing of what was drawn, asked, typed or drawn on the map of the page. */
function withNotesOf(state, bare, flights) {
  const { groups: known, targets } = bare.meta;
  const there = new Set(groups(state).map(({ id }) => id)), circles = new Set(zones(state).map(({ id }) => id));
  const notes = Object.fromEntries(Object.entries(known).filter(([id]) => there.has(Number(id)))
    .map(([id, meta]) => [id, Object.freeze(pick(meta, OF_THE_NOTES))]));
  flights.forEach((flight, i) => {
    // one that can go elsewhere is as the draw left it; the others stay where their author put them
    if (flight.isDrawn || flight.isFromPad) notes[flight.groupId] = drawnNotes(state, flight, i);
  });
  const placed = targets.map((t) => ({ ...t, zoneId: circles.has(t.zoneId) ? t.zoneId : null }));
  const scripts = notesOf(bare).filter(({ recipe }) => recipe === SCRIPTS);
  return withNotes(withMeta(state, { groups: Object.freeze(notes), targets: Object.freeze(placed) }), scripts);
}

const drawnNotes = (state, { groupId }, i) => Object.freeze(
  { source: 'generated', role: 'flight', slot: `flight${i + 1}`, site: groups(state).find((g) => g.id === groupId).name });

/** What somebody had taken in hand still is; what he had placed himself is his again. */
const notesBack = (next, state, flights) => Object.fromEntries(flights.map(({ groupId }) => {
  const { [groupId]: was } = state.meta.groups, { [groupId]: now } = next.meta.groups;
  if (was?.source !== 'generated') return [groupId, was ? Object.freeze(pick(was, OF_THE_NOTES)) : undefined];
  return [groupId, Object.freeze({ ...now, ...(was.touched && { touched: true }) })];
}).filter(([, notes]) => notes));
