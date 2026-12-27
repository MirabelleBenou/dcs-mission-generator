/**
 * Who cites whom: triggers, tasks, links, stocks, scripts, objectives. DCS says nothing when something cited goes away: the trigger just
 * never fires.
 *
 * @typedef {{ kind: 'group' | 'unit' | 'zone', id: number, field: string }} Citation
 * @typedef {{ by: { kind: string, id: number | string, name: string }, field: string, breaks: boolean }} Reference
 *   `breaks` is false for a name found in a script: it may be another thing
 */
import { forEach, get, isTable, keys, list } from './lua.js';
import { highestOf, indexOf, memo, zoneTables } from './walk.js';
import { groupById, groupOfUnit, triggers, zones } from './views.js';
import { isScript, scriptNames } from './scripts.js';

// The keys that hold an id, in a task, in a point of a route or in a data link.
const TASK_KEYS = Object.entries({ groupId: 'group', unitId: 'unit', unitIdTrailer: 'unit', zoneId: 'zone' });
const LINK_KEYS = new Map(['linkUnit', 'helipadId', 'missionUnitId'].map((key) => [key, 'unit']));
const AI_TASKS = { a_ai_task: 'ai_task', a_set_ai_task: 'set_ai_task' }; // a pair: the group, then the number of its task
const NO_CITATION = new Set(['payload', 'Radio', 'callsign', 'AddPropAircraft', 'AddPropVehicle']); // a fifth of the tables of a mission
const WAYPOINT_KEYS = ['goToWaypointIndex', 'fromWaypointIndex', 'nWaypointIndx'];
const NO_TARGET = 'EPLRS'; // its groupId is a number of the data link, not a group

const cited = new WeakMap();

/** What is read of a table once is kept as long as the table lives. */
function once(table, read) {
  if (!isTable(table)) return [];
  if (!cited.has(table)) cited.set(table, read(table));
  return cited.get(table);
}

/** What a group cites, in its tasks and its links. Each citation says the path to the id inside the table, for a copy to follow. */
export function citationsOfGroup(table) {
  return once(table, () => {
    const found = [];
    readCitations(table, [], found);
    return found;
  });
}

/** One pass over all the tables of a group, for a mission has tens of thousands. `path` is the same array all along. */
function readCitations(node, path, found) {
  const cite = (kind, id, field) => found.push({ kind, id, field, path: path.slice() });
  forEach(node, (value, key) => {
    if (NO_CITATION.has(key)) return;
    path.push(key);
    if (typeof value === 'number') {
      if (LINK_KEYS.has(key)) cite(LINK_KEYS.get(key), value, key);
    } else if (isTable(value)) {
      if (key === 'params') citationsOfTask(get(node, 'id'), value, path, found);
      if (key === 'groupsForEmbarking') embarked(value, key, path, found);
      if (key === 'distribution') forEach(value, (share, carrier) => isTable(share) && embarked(share, key, [...path, carrier], found));
      readCitations(value, path, found);
    }
    path.pop();
  });
}

function citationsOfTask(task, params, path, found) {
  if (task === undefined || task === NO_TARGET) return;
  for (const [key, kind] of TASK_KEYS) {
    const id = get(params, key);
    if (typeof id === 'number') found.push({ kind, id, field: `${task}.${key}`, path: [...path, key] });
  }
}

/** Troops: a list of groups that get in, and for each carrier the groups it takes. */
function embarked(groups, field, path, found) {
  forEach(groups, (id, key) => typeof id === 'number' && found.push({ kind: 'group', id, field, path: [...path, key] }));
}

/**
 * What a condition or an action cites. The editor leaves old values in the fields that a predicate does not use: its name says which ones
 * count.
 */
function citationsOfPredicate(item) {
  const predicate = String(get(item, 'predicate') ?? ''),
    found = [];
  const add = (kind, id, field) => typeof id === 'number' && found.push({ kind, id, field: `${predicate}.${field}` });
  if (predicate.includes('group') || predicate.endsWith('_g')) add('group', get(item, 'group'), 'group');
  if (predicate.includes('unit') || predicate.endsWith('_u')) add('unit', get(item, 'unit'), 'unit');
  add('zone', get(item, 'zone'), 'zone');
  if (AI_TASKS[predicate]) add('group', get(item, AI_TASKS[predicate], 1), AI_TASKS[predicate]);
  return found;
}

function citationsOfRules(rules) {
  return once(rules, () =>
    list(rules).map((rule) => ({
      citations: ['rules', 'actions'].flatMap((part) => list(get(rule, part)).flatMap(citationsOfPredicate)),
      texts: list(get(rule, 'actions'))
        .concat(list(get(rule, 'rules')))
        .map((item) => get(item, 'text'))
        .filter((t) => typeof t === 'string'),
    })),
  );
}

/** The models of the dynamic spawn: the stock of an airfield, a ship or a pad names the group that new aircraft copy. */
export function citationsOfStocks(warehouses) {
  return once(warehouses, () =>
    ['airports', 'warehouses'].flatMap((section) => {
      const stocks = get(warehouses, section);
      return isTable(stocks)
        ? keys(stocks).flatMap((id) =>
            modelsOf(get(stocks, id, 'aircrafts')).map((c) => ({ ...c, path: [section, id, 'aircrafts', ...c.path] })),
          )
        : [];
    }),
  );
}

function modelsOf(aircraft) {
  return once(aircraft, () =>
    ['planes', 'helicopters'].flatMap((family) => {
      const types = get(aircraft, family);
      if (!isTable(types)) return [];
      return keys(types)
        .map((type) => ({
          kind: 'group',
          id: get(types, type, 'linkDynTempl'),
          field: 'linkDynTempl',
          path: [family, type, 'linkDynTempl'],
        }))
        .filter(({ id }) => typeof id === 'number' && id > 0);
    }),
  );
}

/** Every citation of the mission, with who makes it. */
function* citations(state) {
  const { mission, warehouses } = state.docs,
    { root } = mission;
  for (const { table } of indexOf(root).all) {
    for (const c of citationsOfGroup(table)) yield { ...c, by: { kind: 'group', id: get(table, 'groupId') } };
  }
  for (const c of rulesOf(root)) yield c;
  for (const zone of zoneTables(root)) {
    const unit = get(zone, 'linkUnit');
    if (typeof unit === 'number') yield { kind: 'unit', id: unit, field: 'linkUnit', by: { kind: 'zone', id: get(zone, 'zoneId') } };
  }
  for (const c of citationsOfStocks(warehouses?.root))
    yield { ...c, by: { kind: c.path[0] === 'airports' ? 'airbase' : 'unit', id: c.path[1] } };
}

function rulesOf(root) {
  return ['trigrules', 'goals'].flatMap((where) =>
    citationsOfRules(get(root, where)).flatMap(({ citations: found }, i) =>
      found.map((c) => ({ ...c, by: { kind: where === 'goals' ? 'goal' : 'trigger', id: i + 1 } })),
    ),
  );
}

const KINDS = ['group', 'unit', 'zone'];
const highestIn = (found) =>
  Object.fromEntries(KINDS.map((kind) => [kind, highestOf(found.filter((c) => c.kind === kind).map(({ id }) => id))]));
const citedByPiece = memo((piece) => highestIn(piece.all.flatMap(({ table }) => citationsOfGroup(table))));
const citedByRules = memo((rules) => highestIn(citationsOfRules(rules).flatMap(({ citations: found }) => found)));
const citedByStocks = memo((warehouses) => highestIn(citationsOfStocks(warehouses)));

/** The highest id of each kind that somebody cites, whether the thing still exists or not. */
export function highestCited(state) {
  const { mission, warehouses } = state.docs,
    { root } = mission;
  const tops = [
    ...indexOf(root).pieces.map(citedByPiece),
    ...['trigrules', 'goals']
      .map((where) => get(root, where))
      .filter(isTable)
      .map(citedByRules),
    ...(warehouses ? [citedByStocks(warehouses.root)] : []),
    { group: 0, unit: highestOf(zoneTables(root).map((zone) => get(zone, 'linkUnit'))), zone: 0 },
  ];
  return Object.fromEntries(KINDS.map((kind) => [kind, highestOf(tops.map((top) => top[kind]))]));
}

/** Does anybody cite this, whether it still exists or not? */
export function isCited(state, kind, id) {
  for (const c of citations(state)) if (c.kind === kind && c.id === id) return true;
  return false;
}

/** The citations of things that do not exist: `[{ kind, id, field, by }]`. */
export function brokenCitations(state) {
  const { groups: byGroup, units } = indexOf(state.docs.mission.root),
    zoneIds = new Set(zones(state).map((z) => z.id));
  const exists = { group: (id) => byGroup.has(id), unit: (id) => units.has(id), zone: (id) => zoneIds.has(id) };
  return [...citations(state)].filter(({ kind, id }) => !exists[kind](id)).map(({ kind, id, field, by }) => ({ kind, id, field, by }));
}

/**
 * Who cites these things from outside of them. A group is cited when one of its units is.
 * @param {import('./state.js').State} state
 * @param {{ kind: 'group' | 'unit' | 'zone' | 'target', id: number }[]} refs
 * @returns {Reference[]}
 */
export function referencesTo(state, refs) {
  const wanted = { group: new Set(), unit: new Set(), zone: new Set(), target: new Set() };
  for (const { kind, id } of refs) wanted[kind].add(id);
  const whole = refs
    .filter((r) => r.kind === 'group')
    .map((r) => groupById(state, r.id))
    .filter(Boolean);
  whole.forEach((g) => g.units.forEach((u) => wanted.unit.add(u.id)));
  const found = [];
  for (const { kind, id, field, by } of citations(state)) {
    const inside = wanted[by.kind]?.has(by.id);
    if (wanted[kind].has(id) && !inside) found.push({ by: { ...by, name: nameOf(state, by) }, field, breaks: true });
  }
  return [...found, ...objectiveOf(state, wanted), ...namesInScripts(state, whole, wanted)];
}

function objectiveOf({ meta }, wanted) {
  const { objective, targets } = meta,
    found = [];
  if (wanted.group.has(objective?.group) || wanted.target.has(objective?.target))
    found.push({ by: { kind: 'objective', id: 0, name: '' }, field: 'objective', breaks: false });
  for (const target of targets) {
    if (wanted.zone.has(target.zoneId) && !wanted.target.has(target.id))
      found.push({ by: { kind: 'target', id: target.id, name: '' }, field: 'zoneId', breaks: false });
  }
  return found;
}

function namesInScripts(state, whole, wanted) {
  const units = [...wanted.unit].flatMap((id) => groupOfUnit(state, id)?.units.filter((u) => u.id === id) ?? []);
  const names = new Set([...whole, ...units, ...zones(state).filter((z) => wanted.zone.has(z.id))].map((o) => o.name).filter(Boolean));
  const files = state.files
    .filter(isScript)
    .flatMap((entry) =>
      [...names]
        .filter((name) => scriptNames(entry, name))
        .map((name) => ({ by: { kind: 'file', id: entry.name, name: entry.name.split('/').pop() }, field: name, breaks: false })),
    );
  const quoted = (text) => [...names].filter((name) => text.includes(`"${name}"`) || text.includes(`'${name}'`));
  const inline = citationsOfRules(get(state.docs.mission.root, 'trigrules')).flatMap(({ texts }, i) =>
    texts.flatMap(quoted).map((name) => ({
      by: { kind: 'trigger', id: i + 1, name: nameOf(state, { kind: 'trigger', id: i + 1 }) },
      field: name,
      breaks: false,
    })),
  );
  return [...files, ...inline];
}

function nameOf(state, { kind, id }) {
  if (kind === 'group') return groupById(state, id)?.name ?? '';
  if (kind === 'unit') return groupOfUnit(state, id)?.units.find((u) => u.id === id).name ?? '';
  if (kind === 'zone') return zones(state).find((z) => z.id === id)?.name ?? '';
  return kind === 'trigger' ? (triggers(state)[id - 1]?.name ?? '') : '';
}

/** Does a task of this group send it to a point of its route by its number? Those numbers do not follow when points come and go. */
export function namesWaypoints(table) {
  let found = false;
  forEach(table, (value, key) => {
    found ||= WAYPOINT_KEYS.includes(key) || (isTable(value) && namesWaypoints(value));
  });
  return found;
}
