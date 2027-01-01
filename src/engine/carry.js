/**
 * What goes from a mission into its training. It is taken one thing at a time into a new mission: whatever is not named here stays behind,
 * and what nobody thought of too.
 */

import { blankMission } from '../core/blank.js';
import { entriesOf, withEntries } from '../core/entries.js';
import { distance } from '../core/geo.js';
import { hasLife } from '../core/life.js';
import { assign, fromJS, get, isTable, keys, list, relist, removeIn, setIn } from '../core/lua.js';
import { siteKey } from '../core/locks.js';
import { mentions } from '../core/mentions.js';
import { runOperation } from '../core/ops/registry.js';
import { referencesTo } from '../core/references.js';
import { textOfScript } from '../core/scripts.js';
import { isShip } from '../core/starts.js';
import { withMeta, withRoot } from '../core/state.js';
import { standsFor } from '../core/triggers/arrivals.js';
import { putRules, rulesOf } from '../core/triggers/lists.js';
import { NOTES_FILE, notesOf, withNotes } from '../core/triggers/notes.js';
import { sentencesOf } from '../core/triggers/ours.js';
import { SCRIPTS } from '../core/triggers/sentences.js';
import { RESOURCE_FOLDER, fileOfKey } from '../core/triggers/texts.js';
import { scriptsOf, textOfUserScript } from '../core/triggers/user-scripts.js';
import { airbaseSides, clock, drawings, groups, startsFrom, tasksAt, zones } from '../core/views.js';
import { indexOf } from '../core/walk.js';
import { deckId } from './decks.js';
import { FLEET } from './fleet.js';
import { newNumbers, renumbered, withUsualCallsigns, withoutCallsigns } from './numbers.js';
import { partIn, quietRadio, tuningIn, usualMhz, usualRadios } from './tuning.js';

const isDrawn = ({ meta }) => meta?.source === 'generated';
const isAircraft = ({ category }) => category === 'plane' || category === 'helicopter';

/** What the mission itself is made of, whoever the enemy is: taken as it is. */
const FRAME = ['version', 'currentKey', 'weather', 'coalitions', 'requiredModules', 'forcedOptions', 'groundControl'];
/** The triggers of the file, with what they lean on. Its goals say what the real mission is won with: they do not go. */
const TRIGGERS = ['trig', 'trigrules', 'failures'];
/** A flight takes its aircraft, its place and its radios: no route, no point of an instrument, no text. */
const OF_A_FLIGHT = ['groupId', 'name', 'x', 'y', 'task', 'taskSelected', 'modulation', 'frequency', 'communication', 'uncontrolled',
  'radioSet', 'hidden', 'lateActivation', 'uncontrollable'];
const OF_AN_AIRCRAFT = ['unitId', 'name', 'type', 'skill', 'x', 'y', 'heading', 'psi', 'alt', 'alt_type', 'speed', 'parking', 'parking_id',
  'onboard_num', 'callsign', 'livery_id', 'hardpoint_racks', 'payload', 'Radio', 'AddPropAircraft', 'datalinks', 'dataLinks', 'ropeLength'];
const OF_A_START = ['x', 'y', 'alt', 'alt_type', 'type', 'action', 'speed', 'speed_locked', 'airdromeId', 'helipadId', 'linkUnit',
  'grassAirfieldId', 'formation_template'];
/** What the notes say of a group that stays: not why the draw had put it there. */
const OF_THE_NOTES = ['source', 'role', 'template', 'level', 'threatPoints', 'formation', 'spacingM', 'set', 'touched', 'locked'];
/** The parts of a mission among its files, that are no picture. */
const DOCUMENTS = /(?:^|\/)(?:dictionary|mapResource)$/;
/** This close to a pad, a flight starts from it. */
const AT_PAD_M = 1000;

const only = (table, names) => fromJS(Object.fromEntries(names.map((name) => [name, get(table, name)])));
/** Those of these fields that it has. */
export const pick = (object, names) => Object.fromEntries(names.filter((name) => object[name] !== undefined)
  .map((name) => [name, object[name]]));

/**
 * @typedef {object} Flight one that the training is drawn for
 * @property {number} groupId its number in the training
 * @property {number} wasId the one that it had
 * @property {string|null} role that it had in a team
 * @property {number|undefined} servesId the one that it is the support of, by the number that this one had
 * @property {'players'|'ai'} crew
 * @property {number|undefined} airfieldId where it starts, and stays
 * @property {boolean} isFromPad it started from a pad that goes away
 * @property {boolean} isUsual it is as the draw left it
 * @property {boolean} isRetuned its frequencies, or one of its team, may come from the seed of a draw, and tell it: it is to have others
 * @property {boolean} isChosen its own is that of its author, and stays all the same
 * @property {string} category
 * @property {number} startS the hour that somebody gave it, or 0
 *
 * @param {import('../core/state.js').State} given a mission that was drawn
 * @param {{ terrain: object, tables: object, around: 'same'|'twin' }} context elsewhere, what somebody made the objective does not go: it
 *   is the answer
 * @returns {{ state: object, flights: Flight[], restore: (state: object) => object, isKnown: (place: { x: number, y: number }) => boolean,
 *   aimId: number|undefined, stays: object, left: object }}
 *   state: a new mission that only holds what stays; restore: gives the flights their notes back, once it is drawn; isKnown: something of
 *   the draw was at this very place, or a flight went there; aimId: the number of the group that somebody made the objective, when it
 *   stays; stays, left: what to say, see `trainingFrom`
 */
export function carried(given, { terrain, tables, around }) {
  // the life of the bases is no work of anybody, and comes back around what is drawn
  const state = hasLife(given) ? runOperation({ state: given, terrain, tables }, 'set_life', { asked: null }).state : given;
  const { order, summary } = state.meta.generator, tuning = tuningIn(state, tables);
  const all = groups(state), aim = aimOf(state, all), isAimLeft = around === 'twin' && aim !== null;
  const ours = all.filter((g) => isAircraft(g) && g.side === order.side
    && (g.players > 0 || (isDrawn(g) && g.meta.role === 'flight')));
  // the ship that flights leave from is where they are: it goes with them
  const isTheirs = (g) => g.meta?.slot === FLEET && g.units.some(({ id }) => ours.some(({ route }) => route[0]?.padUnitId === id));
  const drawn = all.filter((g) => isDrawn(g) && !ours.includes(g) && !isTheirs(g));
  const leaving = [...drawn, ...(isAimLeft ? aim.groups : [])];
  const targets = state.meta.targets.filter((t) => t.source === 'generated' || (isAimLeft && t === aim.target));
  const gone = namesOf(state, leaving);
  const scripts = scriptsOf(state, tables);
  const told = scripts.filter(({ name }) => speaksOf(textOfUserScript(state, name), gone)).map(({ name }) => name);

  const pads = drawn.filter((g) => g.category === 'static' && g.meta.slot === 'farp');
  const found = ours.map((g) => flightOf(g, { state, pads, tuning })).sort((a, b) => a.slot.localeCompare(b.slot) || a.wasId - b.wasId);
  // a frequency keeps away from the others: beside an old one, those of its team tell something of it
  const isRetuned = tuning.isCommonOld || found.some((f) => f.isOld);
  const known = found.map((f) => ({ ...f, isRetuned: isRetuned && f.isDrawn }));
  const { state: bare, triggersGone, aiming } = withoutDraw(unheld(state), {
    drawn: leaving, targets, told, gone, summary, terrain, tables });
  const firstId = Math.min(...all.filter(isDrawn).map(({ id }) => id));
  const { state: made, flights, ids } = assembled(bare, { flights: known, firstId, tables });
  const wasOf = new Map([...ids.group].map(([was, is]) => [is, was]));

  const stays = groups(made).filter((g) => !flights.some((f) => f.groupId === g.id));
  const isOurs = ({ recipe }) => recipe !== SCRIPTS;
  const isOfDraw = ({ id }) => summary?.signals?.some(({ sentenceId }) => sentenceId === id) || summary?.lift?.sentences.includes(id);
  return {
    state: made, flights, isKnown: placesOf([...leaving.flatMap(standsAt), ...ours.flatMap(goesBy)]),
    restore: (next) => withMeta(next, { groups: { ...next.meta.groups, ...notesBack(next, state, { flights, stays, wasOf }) } }),
    aimId: ids.group.get(state.meta.objective?.group) ?? state.meta.objective?.group,
    stays: {
      groups: stays.map(({ name }) => name), zones: zones(made).length, scripts: scriptsOf(made, tables).map(({ name }) => name),
      triggers: rulesOf(made).length - (scriptsOf(made, tables).length ? placesOfScripts(made, tables) : 0),
      targets: made.meta.targets, aim: isAimLeft ? null : aimSaid(aim, made),
      radios: flights.filter((f) => f.isChosen).map(nameIn(made)),
      aiming: aiming.filter((name) => stays.some((g) => g.name === name)), numbered: ids.held,
      // the pictures and the sounds that its triggers show or play
      files: made.files.filter(({ name }) => name.startsWith(RESOURCE_FOLDER) && !/\.lua$/i.test(name) && !DOCUMENTS.test(name)).length,
    },
    left: {
      sentences: sentencesOf(state, tables).filter((one) => isOurs(one) && !isOfDraw(one)).length,
      aim: isAimLeft ? aim.said : null, radios: flights.filter((f) => f.isRetuned && !f.isChosen).length,
      triggers: triggersGone, scripts: told,
      goals: list(get(state.docs.mission.root, 'goals')).length,
      touched: drawn.filter((g) => g.meta.touched || g.meta.locked).length,
      // those of the page that were written on the map of DCS are counted once
      drawings: drawings(state).length - (state.meta.f10?.length ?? 0)
        + (state.meta.drawings ?? []).reduce((sum, { items }) => sum + items.length, 0),
      files: state.files.map(({ name }) => name).filter((name) => name !== NOTES_FILE && !made.files.some((f) => f.name === name)
        && !told.some((script) => name === RESOURCE_FOLDER + script)).length,
    },
  };
}

/**
 * What somebody made the objective himself, or null: a target, or a group with all of its site, for its trucks would show where it stood.
 * @returns {{ groups: object[], target: object|undefined, said: { group?: string, target?: object } }|null}
 */
function aimOf({ meta: { objective, targets, groups: notes } }, all) {
  const target = targets.find((t) => t.id === objective?.target), group = all.find((g) => g.id === objective?.group);
  if (target) return target.source === 'generated' ? null : { groups: [], target, said: { target } };
  if (!group || isDrawn(group)) return null;
  const isWithIt = ({ id }) => siteKey(notes, id) === siteKey(notes, group.id);
  return { groups: all.filter((g) => isWithIt(g) && !g.players), target: undefined, said: { group: group.name } };
}

/** A target takes another number: it is found again by its place. */
const aimSaid = (aim, { meta: { targets } }) => (aim?.target
  ? { target: targets.find(({ x, y, kind }) => x === aim.target.x && y === aim.target.y && kind === aim.target.kind) } : aim?.said ?? null);
const nameIn = (state) => ({ groupId }) => groups(state).find(({ id }) => id === groupId).name;

const placesOfScripts = (state, tables) => sentencesOf(state, tables).filter(({ recipe }) => recipe === SCRIPTS)
  .flatMap(({ places }) => places).length;

/** What the players of the training must not read. */
function namesOf(state, drawn) {
  const { summary } = state.meta.generator;
  const sites = drawn.map((g) => g.meta?.site).filter(Boolean);
  const units = drawn.flatMap((g) => g.units.map((u) => u.name));
  return [...new Set([...drawn.map((g) => g.name), ...units, ...sites, ...(summary?.signals ?? []).map((s) => s.site)])].filter(Boolean);
}

const standsAt = (g) => [...g.units, ...g.route];
/** Where a flight goes, but not where it leaves from and lands: that is no secret. */
const goesBy = (g) => g.route.slice(1).filter(({ type }) => type !== 'land');
/** Every place that the new draw has made, its own flights' ways among them. */
export const placesIn = (state) => groups(state).filter(isDrawn).flatMap((g) => (g.meta.role === 'flight' ? goesBy(g) : standsAt(g)));

/** Is a place one of these, to the metre? */
function placesOf(places) {
  const known = new Set(places.map(({ x, y }) => `${Math.round(x)} ${Math.round(y)}`));
  const around = [-1, 0, 1];
  return ({ x, y }) => around.some((i) => around.some((j) => known.has(`${Math.round(x) + i} ${Math.round(y) + j}`)));
}

const speaksOf = (text, names) => Boolean(text) && names.some((name) => mentions(text, name));

/** Where a flight is, what it did for the others, and whether it can stay there. */
function flightOf(group, { state, pads, tuning }) {
  const { generator } = state.meta;
  const { id, meta, players, category, route: [start] } = group, part = partIn(generator, group);
  const isAtPad = pads.some((pad) => start?.padUnitId === pad.units[0].id || (!start?.airbaseId && distance(pad, group) < AT_PAD_M));
  const { isOld, isChosen } = isDrawn(group) ? tuning.of(group) : { isOld: false, isChosen: false };
  return { wasId: id, category, isOld, isChosen, frequencyMhz: group.frequencyMhz, slot: (isDrawn(group) && meta.slot) || '',
    role: part?.role ?? null, servesId: part?.forId, crew: players ? 'players' : 'ai',
    airfieldId: start?.airbaseId ?? (isShip(state, start?.padUnitId) ? deckId(start.padUnitId) : undefined),
    isFromPad: isAtPad, isDrawn: isDrawn(group),
    isUsual: isDrawn(group) && !meta.touched, startS: ownHourOf(group, generator.summary) };
}

/** The hour at which somebody chose that it starts; that of the last draw is not one, and the training gives its own. */
function ownHourOf({ id, meta, route: [start] }, summary) {
  const hour = Math.round(start?.etaS ?? 0), given = summary?.routes?.find((r) => r.groupId === id)?.start?.startS;
  const isOurs = given === undefined ? meta?.source === 'generated' && !meta.touched : Math.abs(hour - given) <= 2;
  return isOurs ? 0 : hour;
}

/** The padlocks hold the real mission, not its training: the draw goes whole, and a flight takes a new route. */
const unheld = (state) => withMeta(state, {
  groups: Object.fromEntries(Object.entries(state.meta.groups).map(([id, { locked: _, ...notes }]) => [id, notes])),
});

/** The mission once the core has taken the draw away, with what spoke of it; an airfield that was only lent is given back. */
function withoutDraw(state, { drawn, targets, told, gone, summary, terrain, tables }) {
  const run = (from, op, input) => runOperation({ state: from, terrain, tables }, op, input).state;
  const sentences = sentencesOf(state, tables).filter(({ recipe }) => recipe !== SCRIPTS);
  const quiet = sentences.reduce((from, { id }) => run(from, 'delete_trigger', { sentenceId: id }), state);
  const unscripted = told.reduce((from, name) => run(from, 'remove_file', { name }), quiet);
  const refs = [...drawn.map(({ id }) => ({ kind: 'group', id })), ...targets.map(({ id }) => ({ kind: 'target', id })),
    ...leftBehind(state, unscripted)];
  const circles = targets.filter(({ zoneId }) => zoneId).map(({ zoneId: id }) => ({ kind: 'zone', id }));
  const { state: silent, count: triggersGone } = withoutTold(unscripted, { names: gone, refs: [...refs, ...circles], tables });
  // a group that stays, and that went for one of the draw, still shows the way
  const aiming = [...new Set(referencesTo(silent, refs).filter(({ by }) => by.kind === 'group').map(({ by }) => by.name))];
  const bare = refs.length ? run(silent, 'delete_objects', { refs, evenIfReferenced: true }) : silent;
  const used = new Set(groups(bare).map(startsFrom)), sides = airbaseSides(bare);
  const lent = (summary?.airbases ?? []).filter(({ airbaseId, side }) => sides[airbaseId] === side && !used.has(airbaseId));
  const given = lent.reduce((from, { airbaseId }) => run(from, 'set_airbase', { airbaseId, side: 'neutrals' }), bare);
  return { triggersGone, aiming, state: given };
}

/**
 * What is left of the sentences whose triggers somebody changed or took away in the editor of DCS: their zones still stand around the
 * enemy, and the men who were to get off still wait where they would have.
 * @returns {{ kind: 'zone'|'group', id: number }[]}
 */
function leftBehind(state, quiet) {
  const notes = notesOf(state), named = notes.flatMap(({ made, name }) => [made?.zoneId, made?.fromZoneId].filter(Boolean)
    .map((zoneId) => [zoneId, name]));
  const men = new Set(notes.flatMap(({ made }) => made?.groupIds ?? []));
  return [
    ...zones(quiet).filter(({ id, name }) => named.some(([zoneId, said]) => zoneId === id && name.startsWith(said)))
      .map(({ id }) => ({ kind: 'zone', id })),
    ...groups(quiet).filter((group) => men.has(group.id) && standsFor(group)).map(({ id }) => ({ kind: 'group', id })),
  ];
}

/** Every text that a table leads to: its own, those of its keys, and those of the scripts that it loads. */
function textsIn(state, value) {
  if (typeof value === 'string') {
    const file = fileOfKey(state, value), entry = file && state.files.find(({ name }) => name === RESOURCE_FOLDER + file);
    return [value, get(state.docs.dictionary?.root, value), entry && textOfScript(entry)].filter((text) => typeof text === 'string');
  }
  return isTable(value) ? keys(value).flatMap((key) => textsIn(state, get(value, key))) : [];
}

/**
 * The mission without the triggers of the file that name something of the draw, by its name or by its number: a trigger is one thing, and
 * goes as a whole.
 */
function withoutTold(state, { names, refs, tables }) {
  const citing = new Set(referencesTo(state, refs).filter(({ by }) => by.kind === 'trigger').map(({ by }) => by.id));
  const isTold = (rule, i) => citing.has(i + 1) || textsIn(state, rule).some((text) => speaksOf(text, names));
  const places = rulesOf(state).map((rule, i) => (isTold(rule, i) ? i + 1 : 0)).filter(Boolean);
  // the last first: the others keep their places
  const quiet = places.toReversed().reduce((from, place) => putRules(from, tables.triggerCatalog, [place], []), state);
  return { count: places.length, state: quiet };
}

/**
 * A new mission of the same day and place, with what stays of this one.
 * @param {{ flights: Flight[], firstId: number, tables: object }} context firstId: the number of the first group of the last draw
 * @returns {{ state: object, flights: Flight[], ids: ReturnType<typeof newNumbers> }} the flights, and what was placed after the draw,
 *   under their new numbers
 */
function assembled(bare, { flights: known, firstId, tables }) {
  const { date, startS } = clock(bare), [Year, Month, Day] = date.split('-').map(Number);
  const fresh = blankMission(tables, { theatre: bare.theatre, date: { Year, Month, Day }, startS });
  const { root } = bare.docs.mission;
  const hasTriggers = rulesOf(bare).length > 0;
  let next = fresh.docs.mission.root;
  const take = (...path) => { if (get(root, ...path) !== undefined) next = setIn(next, path, get(root, ...path)); };
  [...FRAME, ...(hasTriggers ? TRIGGERS : [])].forEach((name) => take(name));
  ['blue', 'red', 'neutrals'].forEach((side) => take('coalition', side, 'country'));
  take('triggers', 'zones');
  const { groups: placements } = indexOf(root), bareOf = new Map(known.map((flight) => {
    const { path, table } = placements.get(flight.wasId);
    return [flight.wasId, { path, table: stripped(bare, flight, { table, tables }) }];
  }));
  bareOf.forEach(({ path, table }) => { next = setIn(next, path, table); });
  // one that was placed here before another draw still says how many groups the first one had
  const isLater = ({ id, meta }) => !bareOf.has(id) && (id > firstId || meta?.source === 'placed');
  const later = groups(bare).filter(isLater).map(({ id }) => id).sort((a, b) => a - b);
  const quiet = withNotes(withRoot(bare, 'mission', next), scriptNotes(bare));
  const ids = newNumbers(quiet, [...bareOf.keys(), ...later], scriptTexts(bare));
  const shipOf = ({ airfieldId }) => (airfieldId < 0 ? { airfieldId: deckId(ids.unit.get(-airfieldId) ?? -airfieldId) } : null);
  const flights = known.map((flight) => ({ ...flight, ...shipOf(flight), groupId: ids.group.get(flight.wasId) ?? flight.wasId }));
  indexOf(next).all.forEach(({ path, table }) => { next = setIn(next, path, renumbered(table, ids)); });
  // nobody chose the callsigns of a flight that is as the draw left it: they count from the first again
  const usual = flights.filter((flight) => flight.isUsual).map((flight) => ({ ...flight, ...placements.get(flight.wasId) }));
  usual.forEach(({ path }) => { next = setIn(next, path, withoutCallsigns(get(next, ...path))); });
  usual.forEach(({ path, country, category }) => {
    next = setIn(next, path, withUsualCallsigns(get(next, ...path), withRoot(fresh, 'mission', next), tables, { country, category }));
  });
  const written = withRoot(fresh, 'mission', next);
  return { flights, ids, state: withNotesOf(withDocs(written, bare, ids), bare, { flights, ids }) };
}

/** The scripts that the triggers of a mission run, typed there or loaded. */
const scriptTexts = (state) => rulesOf(state).flatMap((rule) => list(get(rule, 'actions')))
  .filter((action) => /script/.test(get(action, 'predicate') ?? '')).flatMap((action) => textsIn(state, action));

/** A flight on the ground with its engines off, and nothing to do yet. */
function stripped(state, { wasId: groupId, isFromPad, startS, isRetuned, isChosen, frequencyMhz, category }, { table, tables }) {
  // the channels of an old team go with it: without a team, the draw writes no others over them
  const heard = (unit) => (isChosen ? quietRadio(tables, category, unit, { keptMhz: frequencyMhz })
    : usualRadios(tables, category, unit, frequencyMhz));
  const unitOf = (unit) => only(isRetuned ? heard(unit) : unit, OF_AN_AIRCRAFT);
  const ownMhz = usualMhz(tables, category, get(table, 'units', 1, 'type'));
  const start = get(table, 'route', 'points', 1);
  const isHeld = tasksAt(state, groupId, 0).map(({ auto, option }) => auto || option !== null);
  const kept = entriesOf(start).filter((_, i) => isHeld[i]);
  const tasks = { id: 'ComboTask', params: { tasks: {} } };
  const point = withEntries(assign(only(start, OF_A_START), { name: '', ETA: startS, ETA_locked: true, task: tasks }), kept, groupId);
  const free = isFromPad ? removeIn(removeIn(point, ['helipadId']), ['linkUnit']) : point;
  const units = get(table, 'units');
  return assign(only(table, OF_A_FLIGHT), { start_time: startS, tasks: {}, ...(isRetuned && !isChosen && { frequency: ownMhz }),
    units: relist(units, list(units).map(unitOf)), route: { points: [free] } });
}

/**
 * The stocks of what stays, the settings of the game, and the texts and the files that it asks for: in a file of before the version 19 of
 * the format, every name is a key of the dictionary.
 */
function withDocs(state, bare, ids) {
  const { docs } = bare;
  let next = state;
  const airports = get(docs.warehouses?.root, 'airports');
  if (isTable(airports)) next = withRoot(next, 'warehouses', setIn(next.docs.warehouses.root, ['airports'], airports));
  const units = new Set(groups(next).flatMap((g) => g.units.map(({ id }) => id))), stocks = get(docs.warehouses?.root, 'warehouses');
  // what still has this number in the stocks is gone, when another has it now
  const isGiven = new Set(ids.unit.values()), nowOf = (id) => ids.unit.get(id) ?? (isGiven.has(id) ? null : id);
  const own = isTable(stocks) ? keys(stocks).filter((id) => units.has(nowOf(id))) : [];
  own.forEach((id) => {
    next = withRoot(next, 'warehouses', setIn(next.docs.warehouses.root, ['warehouses', nowOf(id)], get(stocks, id)));
  });
  const difficulty = get(docs.options?.root, 'difficulty');
  if (isTable(difficulty)) next = withRoot(next, 'options', setIn(next.docs.options.root, ['difficulty'], difficulty));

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
function withNotesOf(state, bare, { flights, ids }) {
  const { groups: known, targets } = bare.meta;
  const there = new Set(groups(state).map(({ id }) => id)), circles = new Set(zones(state).map(({ id }) => id));
  // those of the flights go by their new numbers
  const were = new Set(flights.map((f) => f.wasId));
  const nowOf = (id) => ids.group.get(id) ?? id;
  const notes = Object.fromEntries(Object.entries(known).filter(([id]) => there.has(nowOf(Number(id))) && !were.has(Number(id)))
    .map(([id, meta]) => [nowOf(Number(id)), Object.freeze({ ...pick(meta, OF_THE_NOTES), ...(meta.set && { set: nowOf(meta.set) }),
      // its ship is no longer that of a draw, or the next one would take it away
      ...(meta.slot === FLEET && { source: 'placed' }) })]));
  flights.forEach((flight, i) => {
    // one that can go elsewhere is as the draw left it; the others stay where their author put them
    if (flight.isDrawn || flight.isFromPad) notes[flight.groupId] = drawnNotes(state, flight, i);
    else if (known[flight.wasId]) notes[flight.groupId] = Object.freeze(pick(known[flight.wasId], OF_THE_NOTES));
  });
  // the number of one that was placed after the draw says how many targets the draw had
  const placed = targets.map((t, i) => ({ ...t, id: i + 1, zoneId: circles.has(t.zoneId) ? t.zoneId : null }));
  return withNotes(withMeta(state, { groups: Object.freeze(notes), targets: Object.freeze(placed) }), scriptNotes(bare));
}

/** Of our sentences, only the one that loads the scripts of the user stays. */
const scriptNotes = (state) => notesOf(state).filter(({ recipe }) => recipe === SCRIPTS);

const drawnNotes = (state, { groupId, startS }, i) => Object.freeze({
  source: 'generated', role: 'flight', slot: `flight${i + 1}`, site: groups(state).find((g) => g.id === groupId).name,
  // the draw then knows that the hour is not its own
  ...(startS > 0 && { touched: true }),
});

/** What somebody had taken in hand still is; what he had placed himself is his again, with the padlock that he had put on it. */
const notesBack = (next, state, { flights, stays, wasOf }) => Object.fromEntries([...flights.map((f) => [f.groupId, f.wasId]),
  ...stays.map(({ id }) => [id, wasOf.get(id) ?? id])].filter(([, wasId]) => state.meta.groups[wasId]).map(([id, wasId]) => {
    const { [wasId]: was } = state.meta.groups, { [id]: now } = next.meta.groups;
    if (was.source !== 'generated') return [id, Object.freeze({ ...now, ...pick(was, ['source', 'role', 'touched', 'locked']) })];
    return [id, Object.freeze({ ...now, ...pick(was, ['touched', 'locked']) })];
  }));
