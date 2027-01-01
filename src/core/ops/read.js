/** Questions about the mission. They change nothing, and answer in plain JSON, short enough for a language model. */
import { get, isTable, keys, list, toJS } from '../lua.js';
import { check } from '../checks.js';
import { distance } from '../geo.js';
import { NAMES_IN_FULL } from '../dictionary.js';
import { mission } from '../edit.js';
import { referencesTo } from '../references.js';
import { isLife } from '../life.js';
import { isScript } from '../scripts.js';
import { standsFor } from '../stands.js';
import { MODULES, countryHas, countryInfo, typeInfo, vehicleTypes } from '../tables.js';
import { airbaseSides, briefing, clock, drawings, groupById, groupOfUnit, groups, rawGroup, triggers, weather, zones } from '../views.js';
import { SIDES } from '../state.js';
import { Refusal } from '../refusal.js';
import { CATEGORY, ID, METRES, NAME, POINT, REFUSALS, SIDE, TEXT, YES_NO, defineOp, fields, refs } from './define.js';
import { sentencesNaming } from '../triggers/check.js';
import { sentencesOf } from '../triggers/ours.js';
import { SCRIPTS } from '../triggers/sentences.js';
import { aircraftCategory } from './flight.js';
import { resolveRef, resolveRefs } from './refs.js';

const USUAL_LIMIT = 50;
const NEWEST_VERSION = 23;
const LIMIT = { type: 'integer', minimum: 1, maximum: 1000 };
const readOp = (op) => defineOp({ kind: 'read', ...op });

function countBy(items, keyOf) {
  return items.reduce((counts, item) => ({ ...counts, [keyOf(item)]: (counts[keyOf(item)] ?? 0) + 1 }), {});
}

/** What the mission holds that no operation changes: it goes back into the file as it came. */
function keptAsIs(state, sentences) {
  const root = mission(state),
    counts = {
      triggers: triggers(state).length - sentences.reduce((n, { places }) => n + places.length, 0),
      goals: list(get(root, 'goals')).length,
      drawings: drawings(state).length,
      scripts: state.files.filter(isScript).length,
      otherFiles: state.files.filter((entry) => !isScript(entry) && entry.name !== 'theatre' && !entry.name.endsWith('/')).length,
      linkedZones: zones(state).filter((zone) => zone.linkedTo !== null).length,
      linkedStatics: groups(state).filter((group) => group.category === 'static' && group.units.some((unit) => unit.linkedTo !== null))
        .length,
    };
  return Object.entries(counts)
    .filter(([, count]) => count)
    .map(([what, count]) => ({ what, count }));
}

/** What the user should know of a mission that comes from outside. */
function strangeThings(state, tables) {
  const root = mission(state),
    modules = get(root, 'requiredModules'),
    found = [],
    version = get(root, 'version');
  if (isTable(modules) && keys(modules).length)
    found.push({ code: 'MODULES_REQUIRED', params: { modules: keys(modules).map(String) }, refs: [] });
  for (const name of state.archive?.doubles ?? []) found.push({ code: 'FILE_TWICE', params: { name }, refs: [] });
  if (Object.values(state.docs).some((doc) => doc?.foreign)) found.push({ code: 'NOT_UTF8', params: {}, refs: [] });
  if (version < NAMES_IN_FULL) found.push({ code: 'OLD_VERSION', params: { version, namesInFull: NAMES_IN_FULL }, refs: [] });
  if (version > NEWEST_VERSION) found.push({ code: 'NEWER_VERSION', params: { version, known: NEWEST_VERSION }, refs: [] });
  const strange = groups(state)
    .filter((g) => ['vehicle', 'plane', 'helicopter'].includes(g.category))
    .flatMap((g) => g.units.filter((u) => !typeInfo(tables, g.category, u.type)).map((u) => u.type));
  if (strange.length) found.push({ code: 'TYPES_NOT_KNOWN', params: { types: [...new Set(strange)].sort() }, refs: [] });
  return found;
}

export const describeMission = readOp({
  name: 'describe_mission',
  summary: 'Sums up the mission: map, day, sides, numbers, player flights, weather, and what is kept without being changeable here.',
  input: fields({}),
  returns: { mission: 'the summary', kept: 'what goes back into the file as it came: `[{ what, count }]`' },
  run({ state, tables }) {
    const everything = groups(state),
      all = everything.filter((g) => !isLife(g)),
      life = everything.length - all.length,
      sentences = sentencesOf(state, tables),
      { title } = briefing(state),
      { preset, temperatureC, winds, dynamic } = weather(state);
    const flights = all
      .filter((g) => g.players)
      .map(({ id, name, side, units, route }) => ({
        id,
        name,
        side,
        type: units[0].type,
        players: units.filter((u) => u.player).length,
        airbaseId: route[0]?.airbaseId ?? null,
      }));
    const summary = {
      theatre: state.theatre,
      title,
      ...clock(state),
      groups: Object.fromEntries(
        SIDES.map((side) => [
          side,
          countBy(
            all.filter((g) => g.side === side),
            (g) => g.category,
          ),
        ]),
      ),
      units: all.reduce((n, g) => n + g.units.length, 0),
      ...(life > 0 && { life }), // what is there for the eye alone, counted nowhere else
      playerFlights: flights.slice(0, USUAL_LIMIT),
      objective: state.meta.objective,
      targets: state.meta.targets.length,
      sentences: sentences.filter(({ recipe }) => recipe !== SCRIPTS).length,
      weather: { dynamic, preset, temperatureC, groundWind: winds[0] },
    };
    return { mission: summary, kept: keptAsIs(state, sentences), warnings: strangeThings(state, tables) };
  },
});

// ---------------------------------------------------------------- lists

const KINDS = {
  group: (state) =>
    groups(state).map(({ id, name, side, country, category, x, y, units }) => ({
      id,
      name,
      type: units[0]?.type ?? null,
      side,
      country,
      category,
      x,
      y,
      units: units.length,
    })),
  unit: (state) =>
    groups(state).flatMap(({ id: groupId, name: groupName, side, country, category, units }) =>
      units.map(({ id, name, type, x, y }) => ({ id, name, type, side, country, category, x, y, groupId, groupName })),
    ),
  zone: (state) => zones(state).map(({ id, name, shape, x, y, radiusM }) => ({ id, name, type: shape, x, y, radiusM })),
  target: (state) => state.meta.targets.map(({ id, kind, x, y, zoneId }) => ({ id, name: '', type: kind, x, y, zoneId })),
  trigger: (state) => triggers(state).map(({ index, name, rules, actions }) => ({ id: index, name, type: 'trigger', rules, actions })),
  drawing: (state) => drawings(state).map(({ index, name, layer }) => ({ id: index, name, type: layer })),
  file: (state) => state.files.map(({ name, size }) => ({ id: name, name, type: 'file', bytes: size })),
};

/** A part of a list, and where the next part starts. */
function page(name, items, limit = USUAL_LIMIT, cursor = '0') {
  const from = Number(cursor),
    next = from + limit;
  return { [name]: items.slice(from, next), total: items.length, nextCursor: next < items.length ? String(next) : null };
}

/** The things within a radius of a point, closest first, each with its distance; all of them without a point. */
function near(items, center, radiusM) {
  if (!center) {
    if (radiusM !== undefined) throw new Refusal('RADIUS_WITHOUT_CENTER');
    return items;
  }
  return items
    .filter((item) => item.x !== undefined && item.x !== null)
    .map((item) => ({ ...item, distanceM: Math.round(distance(center, item)) }))
    .filter((item) => item.distanceM <= (radiusM ?? Infinity))
    .sort((a, b) => a.distanceM - b.distanceM);
}

const holds =
  (text) =>
  (...values) =>
    !text ||
    values.some((value) =>
      String(value ?? '')
        .toLowerCase()
        .includes(text.toLowerCase()),
    );
const PAGE = { 'limit?': LIMIT, 'cursor?': { type: 'string', pattern: '^\\d+$' } };
const PAGED = { total: 'how many there are', nextCursor: 'what to give as `cursor` for the next ones, or null' };
const NO_CENTER = { code: 'RADIUS_WITHOUT_CENTER', when: '`radiusM` without `near`' };

export const listObjects = readOp({
  name: 'list_objects',
  summary: 'Lists the groups, units, zones, targets, triggers, drawings or files, filtered.',
  input: fields({
    kind: { enum: Object.keys(KINDS) },
    'side?': SIDE,
    'category?': CATEGORY,
    'text?': TEXT,
    'near?': POINT,
    'radiusM?': METRES,
    ...PAGE,
  }),
  refuses: [NO_CENTER],
  returns: { items: 'id, name, type, side, place, number of units; of a unit, its `groupId`', ...PAGED },
  run({ state }, { kind, side, category, text, near: center, radiusM, limit, cursor }) {
    const matches = holds(text),
      items = KINDS[kind](state).filter(
        (o) => (!side || o.side === side) && (!category || o.category === category) && matches(o.name, o.type),
      );
    return page('items', near(items, center, radiusM), limit, cursor);
  },
});

const PARTS = {
  units: (view) => ({ units: view.units }),
  route: (view) => ({ route: view.route }),
  tasks: (view, raw) => ({ tasks: pointsIn(raw).map((point) => point.task ?? null) }),
  payload: (view, raw) => ({ payload: unitsIn(raw).map((unit) => ({ unitId: unit.unitId, ...unit.payload })) }),
  radio: (view, raw) => ({ radio: unitsIn(raw).map((unit) => ({ unitId: unit.unitId, channels: unit.Radio ?? null })) }),
  raw: (view, raw) => ({ raw }),
};
const pointsIn = (raw) => Object.values(raw.route?.points ?? {});
const unitsIn = (raw) => Object.values(raw.units ?? {});

export const getObject = readOp({
  name: 'get_object',
  summary: 'Gives the detail of one thing, by parts.',
  input: fields({
    ref: refs(['group', 'unit', 'zone', 'target', 'trigger']).items,
    'parts?': { type: 'array', items: { enum: Object.keys(PARTS) } },
  }),
  refuses: [REFUSALS.notFound, { code: 'AMBIGUOUS_NAME', when: 'several things have this name; `ids` gives them' }],
  returns: { object: 'the detail; `raw` is the Lua table as it is, to read only' },
  run({ state }, { ref, parts = ['units', 'route', 'tasks', 'payload', 'radio'] }) {
    if (ref.kind === 'trigger') return { object: triggerOf(state, ref) };
    const { kind, id } = resolveRef(state, ref);
    if (kind === 'unit')
      return { object: { ...groupOfUnit(state, id).units.find((unit) => unit.id === id), groupId: groupOfUnit(state, id).id } };
    if (kind !== 'group') return { object: (kind === 'zone' ? zones(state) : state.meta.targets).find((thing) => thing.id === id) };
    const { units, route, ...view } = groupById(state, id),
      raw = rawGroup(state, id);
    return { object: Object.assign({ ...view }, ...parts.map((part) => PARTS[part]({ units, route }, raw))) };
  },
});

/** A trigger is known by its place in the list, from 1. */
function triggerOf(state, { id, name }) {
  const index = id ?? triggers(state).findIndex((trigger) => trigger.name === name) + 1,
    table = list(get(mission(state), 'trigrules'))[index - 1];
  if (!table) throw new Refusal('NOT_FOUND', { kind: 'trigger', id: id ?? null, name: name ?? null });
  return { ...triggers(state)[index - 1], raw: toJS(table) };
}

export const findReferences = readOp({
  name: 'find_references',
  summary: 'Says who names a thing: triggers, tasks, links, stocks, scripts, the objective.',
  input: fields({ ref: refs(['group', 'unit', 'zone', 'target']).items }),
  refuses: [REFUSALS.notFound],
  returns: { references: '`[{ by, field, breaks }]`; `breaks` is false for what may be another thing, as a name in a script' },
  run({ state, tables }, { ref }) {
    const found = [resolveRef(state, ref)];
    return { references: [...referencesTo(state, found), ...sentencesNaming(state, tables, found)] };
  },
});

// ---------------------------------------------------------------- what there is to put

const shipsOf = ({ ships }) => Object.entries(ships.types).map(([type, { name, family, years: [from, to] }]) =>
  ({ type, name, family, flyable: false, from, to, module: null }));

/** The types of a category, in the words of the tables. */
function typesOf(tables, category, modules) {
  if (category === 'ship') return shipsOf(tables);
  const isHere = category === 'plane' || category === 'helicopter' ? (info) => info.helicopter === (category === 'helicopter') : () => true;
  const types = category === 'vehicle' ? vehicleTypes(tables, modules) : (category === 'static' ? tables.statics : tables.aircraft).types;
  return Object.entries(types)
    .filter(([, info]) => isHere(info))
    .map(([type, info]) => {
      const [from = null, , to = null] = tables.serviceYears?.vehicles?.[type] ?? [];
      const { name = type, family = info.role ?? null, module = null } = info;
      return { type, name, family, flyable: Boolean(info.task), from, to, module };
    });
}

export const listTypes = readOp({
  name: 'list_types',
  summary: 'Looks for types of units that can be put in the mission. Those that need a module of DCS are left out unless it is asked for.',
  input: fields({
    category: CATEGORY,
    'country?': NAME,
    'year?': { type: 'integer' },
    'family?': NAME,
    'text?': TEXT,
    'modules?': { type: 'array', items: { enum: MODULES } },
    ...PAGE,
  }),
  refuses: [REFUSALS.unknownCountry],
  returns: {
    types: 'the DCS type, its name, its family or role, its years of service (null: not known), the module that it needs, or null',
    ...PAGED,
  },
  run({ tables }, { category, country, year, family, text, modules, limit, cursor }) {
    if (country !== undefined && !countryInfo(tables, country)) throw new Refusal('UNKNOWN_COUNTRY', { country });
    const matches = holds(text),
      served = ({ from, to }) => year === undefined || ((from ?? -Infinity) <= year && year <= (to ?? Infinity));
    const words = ({ type, name }) => matches(type, ...(typeof name === 'string' ? [name] : Object.values(name)));
    const items = typesOf(tables, category, modules).filter(
      (t) => served(t) && (!family || t.family === family) && words(t) && (!country || countryHas(tables, country, category, t.type)),
    );
    return page('types', items, limit, cursor);
  },
});

export const listAirbases = readOp({
  name: 'list_airbases',
  summary: 'Lists the airfields, with their side, their stands and their distance.',
  input: fields({ 'near?': POINT, 'radiusM?': METRES, 'side?': SIDE, 'text?': TEXT, ...PAGE }),
  refuses: [NO_CENTER],
  returns: { airbases: 'id, name, side; with a terrain: place, runways, stands for planes and for helicopters', ...PAGED },
  run({ state, terrain, tables }, { near: center, radiusM, side, text, limit, cursor }) {
    const sides = airbaseSides(state),
      names = tables.theatres.theatres[state.theatre]?.airports ?? {},
      matches = holds(text);
    const fromTerrain = ({ id, name, x, y, runways, stands }) => ({
      id,
      name,
      x,
      y,
      runways: runways.length,
      stands: { plane: stands.filter((s) => s.plane).length, helicopter: stands.filter((s) => s.helicopter).length },
    });
    const all = terrain ? terrain.airfields.map(fromTerrain) : Object.entries(names).map(([id, name]) => ({ id: Number(id), name }));
    const items = all
      .map((field) => ({ ...field, side: sides[field.id] ?? 'neutrals' }))
      .filter((field) => (!side || field.side === side) && matches(field.name));
    const warnings = terrain ? [] : [{ code: 'NO_TERRAIN_DATA', params: {}, refs: [] }];
    return { ...page('airbases', near(items, center, radiusM), limit, cursor), warnings };
  },
});

export const listStands = readOp({
  name: 'list_stands',
  summary: 'Lists the stands of an airfield that an aircraft fits on.',
  input: fields({ airbaseId: ID, type: NAME, 'freeOnly?': YES_NO }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.unknownType,
    { code: 'NO_TERRAIN_DATA', when: 'without a terrain, nobody knows where the stands are' },
  ],
  returns: { stands: 'id, painted name, place, size, and `takenBy`: the id of a group, or null; where two share a name, `#id` says which' },
  run(ctx, { airbaseId, type, freeOnly = false }) {
    const stands = standsFor(ctx, airbaseId, aircraftCategory(ctx.tables, type), type);
    return { stands: freeOnly ? stands.filter((stand) => stand.takenBy === null) : stands };
  },
});

export const checkMission = readOp({
  name: 'check_mission',
  summary: 'Runs all the checks, and gives what they found, and what nobody could look at.',
  input: fields({ 'refs?': refs(['group', 'unit', 'zone', 'target']) }),
  refuses: [REFUSALS.notFound],
  returns: {
    findings: 'the checks that found something: `{ code, severity, params, refs }`; `blocking`: DCS refuses the mission or spoils it',
    notLooked: 'the checks that could not look: `[{ code, why, types? }]`, such as `noTerrain`, or `unknownType` with the types',
  },
  run(ctx, { refs: wanted }) {
    const all = check(ctx.state, ctx),
      found = all.filter((c) => c.state === 'toSee'),
      notLooked = all
        .filter((c) => c.state === 'notLooked')
        .map(({ code, why, params: { types } }) => ({ code, why, ...(types && { types }) }));
    if (!wanted) return { findings: found, notLooked };
    const asked = new Set(
      resolveRefs(ctx.state, wanted).flatMap(({ kind, id }) => [
        `${kind} ${id}`,
        ...(kind === 'group' ? groupById(ctx.state, id).units.map((u) => `unit ${u.id}`) : []),
      ]),
    );
    return { findings: found.filter((c) => c.refs.some(({ kind, id }) => asked.has(`${kind} ${id}`))), notLooked };
  },
});
