/**
 * A trigger in plain words: pieces that the screen turns into sentences, each with the code of its sentence and its values. The sentences
 * of the codes are in `data/tables/trigger_catalog.json`.
 *
 * @typedef {{ type: string, value: string | number | boolean | null, label?: string | null, ref?: { kind: string, id: number },
 *   missing?: boolean, start?: string }} PieceValue
 *   `label`: the name of what `ref` names; `missing`: it is gone, or was never said; `start`: the first line of a script, whose `value` is
 *   its number of lines
 * @typedef {{ code: string, known: boolean, values: Record<string, PieceValue> }} Piece
 *   `code` is the name of a predicate, `and` or `or`; not `known`, it has no sentence and is shown as it is
 * @typedef {{ index: number, name: string, kind: string, event: string, conditions: Piece[], actions: Piece[] }} TriggerView
 *   `kind`: `once`, `eachTime`, `always`, `start`; no condition means always true
 */
import { get, isTable, list } from '../lua.js';
import { groupById, groupOfUnit, zones } from '../views.js';
import { loadTables } from '../tables.js';
import { eventOf, joined } from './compile.js';
import { rulesOf } from './lists.js';
import { fileOfKey, textOfKey } from './texts.js';

const SIDE_NUMBERS = ['neutrals', 'red', 'blue'];
const NAMED = { group: 'group', unit: 'unit', cargo: 'unit', zone: 'zone' };
const LONGEST_START = 60;

/** What each type of argument shows of its raw value; the others show it as it is. */
const SHOWN = {
  text: (state, key) => ({ value: textOfKey(state, key) }),
  file: (state, key) => ({ value: fileOfKey(state, key) ?? null, missing: fileOfKey(state, key) === undefined }),
  sideNumber: (state, number) => ({ type: 'side', value: SIDE_NUMBERS[number] ?? null }),
  lua: script,
  luaKey: script,
  task: (state, pair) => ({ ...named(state, 'group', isTable(pair) ? get(pair, 1) : null), value: isTable(pair) ? get(pair, 2) : null }),
};

/** A script is said, not shown: how long it is, and how it starts. */
function script(state, key) {
  const text = String(textOfKey(state, key) ?? ''),
    first = text.trimStart().split('\n', 1)[0].trimEnd();
  return { type: 'script', value: text.trim().split('\n').length, start: first.slice(0, LONGEST_START) };
}

function named(state, kind, id) {
  if (typeof id !== 'number') return { value: id ?? null, missing: true };
  const label = nameOf(state, kind, id);
  return { value: id, ref: { kind, id }, label: label ?? null, missing: label === undefined };
}

function nameOf(state, kind, id) {
  if (kind === 'group') return groupById(state, id)?.name;
  if (kind === 'unit') return groupOfUnit(state, id)?.units.find((unit) => unit.id === id).name;
  return zones(state).find((zone) => zone.id === id)?.name;
}

function valueOf(state, item, { field, type, default: usual = null }) {
  const raw = get(item, field) ?? get(item, `KeyDict_${field}`) ?? usual;
  if (type === 'cargo' && typeof raw === 'string') return { type, value: raw }; // any load of a side: ANY_RED
  if (NAMED[type]) return { type, ...named(state, NAMED[type], raw) };
  const shown = SHOWN[type]?.(state, raw);
  return { type, value: isTable(raw) ? null : raw, ...shown };
}

function pieceOf(state, { predicates }, item) {
  const code = String(get(item, 'predicate') ?? ''),
    known = Object.hasOwn(predicates, code);
  const values = known ? predicates[code].args.map((argument) => [argument.field, valueOf(state, item, argument)]) : [];
  return { code, known, values: Object.fromEntries(values) };
}

/**
 * One trigger of the mission, ours or not, or undefined when there is none at this place.
 * @param {import('../state.js').State} state
 * @param {number} index  its place in the list, from 1
 * @param {object} [tables]
 * @returns {TriggerView | undefined}
 */
export function describeTrigger(state, index, tables = loadTables()) {
  const rule = rulesOf(state)[index - 1],
    catalog = tables.triggerCatalog;
  if (!isTable(rule)) return undefined;
  const kind = get(rule, 'predicate');
  return {
    index,
    name: String(textOfKey(state, get(rule, 'comment') ?? '')),
    kind: Object.hasOwn(catalog.kinds, kind) ? catalog.kinds[kind].code : String(kind),
    event: eventOf(rule),
    conditions: [...joined(list(get(rule, 'rules')))].map(({ join, item }) =>
      join ? { code: join, known: true, values: {} } : pieceOf(state, catalog, item),
    ),
    actions: list(get(rule, 'actions')).map((item) => pieceOf(state, catalog, item)),
  };
}

/** The things that a trigger names and that are not there: `[{ field, kind, id }]`, `field` as in « c_group_dead.group ». */
export function missingIn({ conditions, actions }) {
  return [...conditions, ...actions].flatMap(({ code, values }) =>
    Object.entries(values)
      .filter(([, value]) => value.missing && value.ref)
      .map(([field, { ref }]) => ({ field: `${code}.${field}`, ...ref })),
  );
}
