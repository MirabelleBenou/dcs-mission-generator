/**
 * The list of what a group is told at a point of its route: DCS runs it from the first to the last. What an entry does may be wrapped,
 * once in a condition, once more when it is a command or an option.
 */
import { assign, fromJS, get, isTable, keys, list, relist, sameValue, setIn } from './lua.js';
import { Refusal } from './refusal.js';

export const ENTRIES = ['task', 'params', 'tasks'];
const WRAPPED = 'WrappedAction',
  CONTROLLED = 'ControlledTask';

/** A command of DCS, as a list wants it. */
export const command = (id, params) => ({ id: WRAPPED, params: { action: { id, params } } });
/** An option of DCS, by its number. Without a value it is off. */
export const option = (name, value, more) => command('Option', { name, value, ...more });

/** The entries of a point, in their order. */
export function entriesOf(point) {
  return list(get(point, ...ENTRIES));
}

/** The way to what an entry does, from the entry: past the condition and the wrapping. */
function wayTo(entry) {
  const inner = get(entry, 'id') === CONTROLLED ? ['params', 'task'] : [];
  return get(entry, ...inner, 'id') === WRAPPED ? [...inner, 'params', 'action'] : inner;
}

/** What an entry does: `{ id, key, params, table }`, `table` being that of the action, whatever is around it. */
export function deedOf(entry) {
  const way = wayTo(entry),
    table = way.length ? get(entry, ...way) : entry;
  return { id: get(table, 'id'), key: get(table, 'key'), params: get(table, 'params'), table };
}

/** The entry with other parameters for what it does. If DCS had put it by itself, it is now that of the user: it no longer goes away. */
export function withParams(entry, changes) {
  const way = [...wayTo(entry), 'params'],
    before = get(entry, ...way),
    next = setIn(entry, way, assign(isTable(before) ? before : fromJS({}), changes));
  return next !== entry && get(entry, 'auto') === true ? assign(next, { auto: false }) : next;
}

const STOPS = { durationS: 'duration', atS: 'time', flag: 'userFlag' },
  STARTS = { chancePct: 'probability', flag: 'userFlag' };

/**
 * The entry with other conditions around what it does: `until` and `when` hold those that change, null for one that goes away. Another
 * condition of DCS stays as it is; without any left, the entry is bare again.
 */
export function withConditions(entry, { until = {}, when = {} }) {
  const { id, key, params } = Object.fromEntries(['id', 'key', 'params'].map((field) => [field, get(entry, field)])),
    around = id === CONTROLLED ? params : fromJS({ task: { id, key, params } });
  const changed = (field, names, said) => {
    const now = get(around, field),
      fields = Object.keys(said).map((name) => [names[name], said[name] ?? undefined]),
      next = assign(isTable(now) ? now : fromJS({}), Object.fromEntries(fields));
    return keys(next).length ? next : undefined;
  };
  const condition = changed('condition', STARTS, when),
    stopCondition = changed('stopCondition', STOPS, until),
    deed = get(around, 'task');
  const next =
    condition || stopCondition
      ? assign(entry, { id: CONTROLLED, key: undefined, params: assign(around, { condition, stopCondition }) })
      : assign(entry, { id: get(deed, 'id'), key: get(deed, 'key'), params: get(deed, 'params') });
  return sameValue(next, entry) ? entry : next;
}

/** The point with this list, numbered from 1. Refused: KEPT_AS_IS, for a point whose task is not a list and is not empty. */
export function withEntries(point, entries, groupId) {
  const task = get(point, 'task'),
    bare = !isTable(task) || !keys(task).length;
  if (!bare && get(task, 'id') !== 'ComboTask') throw new Refusal('KEPT_AS_IS', { kind: 'group', id: groupId, why: 'task' });
  const now = get(point, ...ENTRIES);
  if (!entries.length && !isTable(now)) return point;
  let listed = point;
  if (bare) listed = setIn(point, ['task'], { id: 'ComboTask', params: { tasks: {} } });
  else if (!isTable(now)) listed = setIn(point, ENTRIES, {});
  const numbered = entries.map((entry, i) => numberedAs(entry, i + 1));
  return setIn(listed, ENTRIES, relist(get(listed, ...ENTRIES), numbered));
}

const numberedAs = (entry, number) => (isTable(entry) ? assign(entry, { number }) : { ...entry, number });
