/**
 * The fields of a mission that name another thing by its id, and the kind of that thing. This file is the only one that knows them: who
 * looks for the references, follows them in a copy or takes them away reads this list.
 *
 * @typedef {{ kind: 'group' | 'unit' | 'zone', id: number, field: string, path: import('./lua.js').LuaScalar[] }} Citation
 *   `path` leads to the id from the table that was read
 */
import { ENTRIES, deedOf, entriesOf, withParams } from './entries.js';
import { forEach, get, isTable, keys, list, relist, setIn } from './lua.js';

/** In the parameters of a task, whatever the task but one. */
const IN_TASKS = { groupId: 'group', unitId: 'unit', unitIdTrailer: 'unit', zoneId: 'zone' };
const NOT_A_GROUP = 'EPLRS'; // the groupId of this one is a number of the data link

/** Anywhere in a group: in a point of its route, or in the data link of a unit. */
const IN_LINKS = { linkUnit: 'unit', helipadId: 'unit', missionUnitId: 'unit' };

/** Troops: the groups that get in, and for each carrier the groups it takes. */
const IN_TROOPS = { groupsForEmbarking: 'group', distribution: 'group' };

/**
 * In a condition or an action. The editor leaves old values in the fields that a predicate does not use: its name says which ones count.
 */
const IN_RULES = [
  { field: 'group', kind: 'group', in: /group|_g$|^a_activate_static$/ },
  { field: 'unit', kind: 'unit', in: /unit|_u$/ },
  { field: 'zoneunit', kind: 'unit', in: /_zone_unit$/ },
  { field: 'cargo', kind: 'unit', in: /cargo/ },
  { field: 'helipadlist', kind: 'unit', in: /helipad/ },
  { field: 'object', kind: 'group', in: /^a_(?:play_argument|set_altitude)$/ },
  { field: 'object', kind: 'unit', in: /^a_set_ATC_silent_mode$/ },
  { field: 'zone', kind: 'zone', in: /./ },
  // a pair: the group, then the number of its task
  { field: 'ai_task', kind: 'group', in: /^a_ai_task$/, at: [1] },
  { field: 'set_ai_task', kind: 'group', in: /^a_set_ai_task$/, at: [1] },
];

/** In a stock: the group that a dynamic spawn copies, by type of aircraft, and the stocks that fill it up. */
const MODEL = 'linkDynTempl';
const AIRCRAFT = ['planes', 'helicopters'];
const SUPPLIERS = { airports: null, warehouses: 'unit' }; // no operation takes an airfield away

/** What cannot name anything, in a unit: a fifth of the tables of a mission. */
const SILENT = new Set(['payload', 'Radio', 'callsign', 'AddPropAircraft', 'AddPropVehicle']);

/** What a group names, in its tasks and its links. @returns {Citation[]} */
export function citationsInGroup(table) {
  const found = [];
  readGroup(table, [], found);
  return found;
}

/** One pass over all the tables of a group. `path` is the same array all along. */
function readGroup(node, path, found) {
  const cite = (kind, id, field, end = []) => typeof id === 'number' && found.push({ kind, id, field, path: [...path, ...end] });
  forEach(node, (value, key) => {
    if (SILENT.has(key)) return;
    path.push(key);
    if (Object.hasOwn(IN_LINKS, key)) cite(IN_LINKS[key], value, key);
    if (isTable(value)) {
      if (key === 'params') citeTask(cite, get(node, 'id'), value);
      if (Object.hasOwn(IN_TROOPS, key)) citeTroops(cite, key, value, []);
      readGroup(value, path, found);
    }
    path.pop();
  });
}

/**
 * The table of a copy whose troops are shared out among its own aircraft: what each one takes is under the id of its unit, which no path
 * leads to.
 * @param {Map<number, number>} units  the ids of the units, the old and the new
 */
export function withCarriers(table, units) {
  const way = ['route', 'points'],
    sharesOf = (entry) => get(deedOf(entry).params, 'distribution');
  const own = (entry) => {
    const shares = sharesOf(entry);
    if (!isTable(shares) || !keys(shares).some((id) => units.has(id))) return entry;
    return withParams(entry, { distribution: Object.fromEntries(keys(shares).map((id) => [units.get(id) ?? id, get(shares, id)])) });
  };
  const points = list(get(table, ...way)),
    next = points.map((point) => {
      const entries = entriesOf(point),
        shared = entries.map(own);
      return entries.every((entry, i) => entry === shared[i]) ? point : setIn(point, ENTRIES, relist(get(point, ...ENTRIES), shared));
    });
  return next.every((point, i) => point === points[i]) ? table : setIn(table, way, relist(get(table, ...way), next));
}

function citeTask(cite, task, params) {
  if (task === undefined || task === NOT_A_GROUP) return;
  for (const [key, kind] of Object.entries(IN_TASKS)) cite(kind, get(params, key), `${task}.${key}`, [key]);
}

function citeTroops(cite, field, node, end) {
  forEach(node, (value, key) =>
    isTable(value) ? citeTroops(cite, field, value, [...end, key]) : cite(IN_TROOPS[field], value, field, [...end, key]),
  );
}

/** What a condition or an action names. The field is said with its predicate. @returns {Citation[]} */
export function citationsInRule(item) {
  const predicate = String(get(item, 'predicate') ?? '');
  return IN_RULES.filter((row) => row.in.test(predicate))
    .map(({ field, kind, at = [] }) => ({ kind, id: get(item, field, ...at), field: `${predicate}.${field}`, path: [field, ...at] }))
    .filter(({ id }) => typeof id === 'number');
}

/** What the stock of an airfield, a ship or a pad names. @returns {Citation[]} */
export function citationsInStock(stock) {
  const found = [];
  for (const family of AIRCRAFT) {
    const types = get(stock, 'aircrafts', family);
    for (const type of isTable(types) ? keys(types) : []) {
      const id = get(types, type, MODEL);
      if (typeof id === 'number' && id > 0) found.push({ kind: 'group', id, field: MODEL, path: ['aircrafts', family, type, MODEL] });
    }
  }
  const suppliers = get(stock, 'suppliers');
  for (const place of isTable(suppliers) ? keys(suppliers) : []) {
    const kind = SUPPLIERS[get(suppliers, place, 'type')],
      id = get(suppliers, place, 'Id');
    if (kind && typeof id === 'number') found.push({ kind, id, field: 'suppliers', path: ['suppliers', place] });
  }
  return found;
}

// ---------------------------------------------------------------- what may name a thing without our knowing the field

const COUNTS = new Set(['number', 'auto', 'enabled']); // a task says its place in the list
const OF_A_STOCK = new Set(
  (
    'coalition size speed periodicity OperatingLevel_Air OperatingLevel_Eqp OperatingLevel_Fuel unlimitedAircrafts unlimitedMunitions ' +
    'unlimitedFuel allowHotStart dynamicSpawn dynamicCargo aircrafts weapons jet_fuel gasoline diesel methanol_mixture'
  ).split(' '),
);
const RE_ARGUMENT = /[(,]\s*(\d{1,9})\s*(?=[,)])/g;

function addNumbers(value, found, silent) {
  if (Number.isSafeInteger(value) && value > 0) found.add(value);
  if (typeof value === 'string') for (const [, number] of value.matchAll(RE_ARGUMENT)) found.add(Number(number));
  if (!isTable(value) || get(value, 'id') === 'Option') return;
  forEach(value, (inner, key) => {
    if (silent.has(key)) return;
    if (key === 'distribution' && isTable(inner)) for (const id of keys(inner)) if (typeof id === 'number') found.add(id);
    addNumbers(inner, found, silent);
  });
}

/**
 * The numbers that may be ids, in the parts of a mission that name things: the tasks of a group, a list of triggers or its Lua, a stock.
 * An id that is free again is not given to another thing while one of them says it, in a field that we know or not.
 * @returns {Set<number>}
 */
export function numbersInTasks(group) {
  const found = new Set(citationsInGroup(group).map(({ id }) => id));
  for (const point of list(get(group, 'route', 'points'))) addNumbers(get(point, 'task'), found, COUNTS);
  addNumbers(get(group, 'tasks'), found, COUNTS);
  return found;
}

export function numbersInTriggers(table) {
  const found = new Set();
  addNumbers(table, found, COUNTS);
  return found;
}

export function numbersInStock(stock) {
  const found = new Set(citationsInStock(stock).map(({ id }) => id));
  addNumbers(stock, found, OF_A_STOCK);
  return found;
}
