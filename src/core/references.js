/**
 * Who cites whom: triggers, tasks, links, stocks, scripts, objectives. DCS says nothing when something cited goes away: the trigger just
 * never fires.
 *
 * @typedef {{ kind: 'group' | 'unit' | 'zone', id: number, field: string }} Citation
 * @typedef {{ by: { kind: string, id: number | string, name: string }, as: 'trigger' | 'goal' | 'task' | 'link' | 'stock' | 'objective' |
 *   'target' | 'script', what: string | null, index: number | null, field: string, breaks: boolean }} Reference
 *   `by.name` is what the user knows it by, empty for a trigger or an airfield that has no name here: its `id` then says which. `what`: the
 *   DCS name of the task; `index`: the point of the route that gives it, as in `GroupView.route`. `breaks` is false for a name found in a
 *   script: it may be another thing
 */
import { forEach, get, isTable, keys, list } from './lua.js';
import { citationsInGroup, citationsInRule, citationsInStock, numbersInStock, numbersInTasks, numbersInTriggers } from './citations.js';
import { indexOf, memo, zoneTables } from './walk.js';
import { groupById, groupOfUnit, triggers, zones } from './views.js';
import { notesOf } from './triggers/notes.js';
import { isScript, scriptNames } from './scripts.js';

const WAYPOINT_KEYS = ['goToWaypointIndex', 'fromWaypointIndex', 'nWaypointIndx'];
const TRIGGER_LISTS = ['trigrules', 'goals'];
const STOCK_LISTS = ['airports', 'warehouses'];

/** What a group cites, in its tasks and its links. Each citation says the path to the id inside the table, for a copy to follow. */
export const citationsOfGroup = memo(citationsInGroup);

const citationsOfRules = memo((rules) =>
  list(rules).map((rule) => {
    const items = ['rules', 'actions'].flatMap((part) => list(get(rule, part)));
    return {
      citations: items.flatMap(citationsInRule),
      texts: items.map((item) => get(item, 'text')).filter((text) => typeof text === 'string'),
    };
  }),
);

const citationsOfStock = memo(citationsInStock);

/** What the stocks cite. Each citation says the path to it from the root of the file of the stocks. */
export const citationsOfStocks = memo((warehouses) =>
  stocksOf(warehouses).flatMap(({ path, stock }) => citationsOfStock(stock).map((c) => ({ ...c, path: [...path, ...c.path] }))),
);

function stocksOf(warehouses) {
  return STOCK_LISTS.flatMap((section) => {
    const stocks = get(warehouses, section);
    return isTable(stocks)
      ? keys(stocks)
          .map((id) => ({ path: [section, id], stock: get(stocks, id) }))
          .filter(({ stock }) => isTable(stock))
      : [];
  });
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
  for (const c of warehouses ? citationsOfStocks(warehouses.root) : [])
    yield { ...c, by: { kind: c.path[0] === 'airports' ? 'airbase' : 'unit', id: c.path[1] } };
}

function rulesOf(root) {
  return TRIGGER_LISTS.filter((where) => isTable(get(root, where))).flatMap((where) =>
    citationsOfRules(get(root, where)).flatMap(({ citations: found }, i) =>
      found.map((c) => ({ ...c, by: { kind: where === 'goals' ? 'goal' : 'trigger', id: i + 1 } })),
    ),
  );
}

const mentionedInPiece = memo((piece) => new Set(piece.all.flatMap(({ table }) => [...numbersInTasks(table)])));
const mentionedInTriggers = memo(numbersInTriggers);
const mentionedInStock = memo(numbersInStock);
const mentionedInStocks = memo((warehouses) => new Set(stocksOf(warehouses).flatMap(({ stock }) => [...mentionedInStock(stock)])));
const mentionedInNotes = memo((notes) => new Set(JSON.stringify(notes).match(/\d+/g)?.map(Number)));

/**
 * The numbers that something in the file may use as an id, in a field that we know or not: `{ has(id) }`. More than there really are, so
 * that none is missed.
 */
export function mentionedNumbers(state) {
  const { mission, warehouses } = state.docs,
    { root } = mission;
  const lists = [...TRIGGER_LISTS, 'trig'].map((where) => get(root, where)).filter(isTable);
  const sets = [
    ...indexOf(root).pieces.map(mentionedInPiece),
    ...lists.map(mentionedInTriggers),
    ...(warehouses ? [mentionedInStocks(warehouses.root)] : []),
    mentionedInNotes(notesOf(state)),
    new Set(zoneTables(root).map((zone) => get(zone, 'linkUnit'))),
  ];
  return { has: (id) => sets.some((set) => set.has(id)) };
}

/** Does anybody cite this, whether it still exists or not? */
export function isCited(state, kind, id) {
  for (const c of citations(state)) if (c.kind === kind && c.id === id) return true;
  return false;
}

/** The citations of things that do not exist: `[{ kind, id, field, by, as, what, index }]`, the last four as in a `Reference`. */
export function brokenCitations(state) {
  const { groups: byGroup, units } = indexOf(state.docs.mission.root),
    zoneIds = new Set(zones(state).map((z) => z.id));
  const exists = { group: (id) => byGroup.has(id), unit: (id) => units.has(id), zone: (id) => zoneIds.has(id) };
  return [...citations(state)]
    .filter(({ kind, id }) => !exists[kind](id))
    .map((citation) => {
      const { kind, id, field, by } = citation;
      return { kind, id, field, by: { ...by, name: nameOf(state, by) }, ...howCited(citation) };
    });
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
  for (const citation of citations(state)) {
    const { kind, id, field, by } = citation,
      inside = wanted[by.kind]?.has(by.id);
    if (wanted[kind].has(id) && !inside) found.push({ by: { ...by, name: nameOf(state, by) }, ...howCited(citation), field, breaks: true });
  }
  return [...found, ...objectiveOf(state, wanted), ...namesInScripts(state, whole, wanted)];
}

const NOWHERE = { what: null, index: null };

/** How a thing is named: by a trigger, a task of a point, a link or a stock. */
function howCited({ by, field, path = [] }) {
  if (by.kind === 'trigger' || by.kind === 'goal') return { as: by.kind, ...NOWHERE };
  if (by.kind === 'airbase' || path[0] === 'warehouses') return { as: 'stock', ...NOWHERE };
  if (!path.includes('tasks')) return { as: 'link', ...NOWHERE };
  // the tasks of a point, or those that a trigger starts
  return { as: 'task', what: field.includes('.') ? field.split('.')[0] : null, index: path[0] === 'route' ? path[2] - 1 : null };
}

function objectiveOf({ meta }, wanted) {
  const { objective, targets } = meta,
    found = [];
  if (wanted.group.has(objective?.group) || wanted.target.has(objective?.target))
    found.push({ by: { kind: 'objective', id: 0, name: '' }, as: 'objective', ...NOWHERE, field: 'objective', breaks: false });
  for (const target of targets) {
    if (wanted.zone.has(target.zoneId) && !wanted.target.has(target.id))
      found.push({ by: { kind: 'target', id: target.id, name: '' }, as: 'target', ...NOWHERE, field: 'zoneId', breaks: false });
  }
  return found;
}

function namesInScripts(state, whole, wanted) {
  const units = [...wanted.unit].flatMap((id) => groupOfUnit(state, id)?.units.filter((u) => u.id === id) ?? []);
  const names = new Set([...whole, ...units, ...zones(state).filter((z) => wanted.zone.has(z.id))].map((o) => o.name).filter(Boolean));
  const files = state.files.filter(isScript).flatMap((entry) =>
    [...names]
      .filter((name) => scriptNames(entry, name))
      .map((name) => ({
        by: { kind: 'file', id: entry.name, name: entry.name.split('/').pop() },
        as: 'script',
        ...NOWHERE,
        field: name,
        breaks: false,
      })),
  );
  const quoted = (text) => [...names].filter((name) => text.includes(`"${name}"`) || text.includes(`'${name}'`));
  const rules = get(state.docs.mission.root, 'trigrules');
  const inline = (isTable(rules) ? citationsOfRules(rules) : []).flatMap(({ texts }, i) =>
    texts.flatMap(quoted).map((name) => ({
      by: { kind: 'trigger', id: i + 1, name: nameOf(state, { kind: 'trigger', id: i + 1 }) },
      as: 'script',
      ...NOWHERE,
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
  if (kind === 'goal') return get(state.docs.mission.root, 'goals', id, 'comment') ?? '';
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
