/**
 * The orders of a group: what its crews are told at the first point of the route. One table for who writes them and for who reads them.
 * The other tasks of that point are not ours: they keep their place and their text.
 */
import { forEach, get, isTable, keys, setIn } from './lua.js';
import { highestOf } from './walk.js';
import { Refusal } from './refusal.js';

const MOVING = ['vehicle', 'ship', 'plane', 'helicopter'];
/**
 * Each order by its name in the API: the command of DCS, the number of the option if it is one, and who can be given it. The numbers of the
 * rules of engagement do not mean the same thing for an aircraft.
 */
const KNOWN = {
  roe: { command: 'Option', option: 0, for: ['vehicle', 'ship'] },
  dispersalS: { command: 'Option', option: 8, for: ['vehicle'] },
  alarm: { command: 'Option', option: 9, for: ['vehicle', 'ship'] },
  immortal: { command: 'SetImmortal', for: MOVING },
  invisible: { command: 'SetInvisible', for: MOVING },
};
const TASKS = ['task', 'params', 'tasks'];
const VALUE = ['params', 'action', 'params', 'value'];
const names = Object.keys(KNOWN);

/** A group is neither immortal nor invisible until it is told so: saying no then takes no task. */
const isSaid = (value) => value !== undefined && value !== false;

function orderTask(name, value, number) {
  const { command, option } = KNOWN[name],
    params = option === undefined ? { value } : { name: option, value };
  return { number, auto: false, enabled: true, id: 'WrappedAction', params: { action: { id: command, params } } };
}

/** The tasks that give a new group its orders, after the `before` that it has already. */
export function orderTasks(orders = {}, before = 0) {
  return names.filter((name) => isSaid(orders[name])).map((name, i) => orderTask(name, orders[name], before + i + 1));
}

/**
 * The tasks of a point that give an order: `{ name: { key, value } }`, `key` being its place in the list. DCS runs them one after the
 * other, so the last one counts. A task that is switched off gives none.
 */
function tasksOfOrders(point) {
  const found = {},
    tasks = get(point, ...TASKS);
  if (!isTable(tasks)) return found;
  forEach(tasks, (task, key) => {
    if (get(task, 'id') !== 'WrappedAction' || get(task, 'enabled') === false) return;
    const action = get(task, 'params', 'action'),
      option = get(action, 'params', 'name');
    const name = names.find((n) => KNOWN[n].command === get(action, 'id') && (KNOWN[n].option === undefined || KNOWN[n].option === option));
    if (name) found[name] = { key, value: get(task, ...VALUE) };
  });
  return found;
}

/** The orders that a point gives: `{ roe, alarm, dispersalS, immortal, invisible }`, without those it does not give. */
export function ordersOf(point) {
  const said = Object.entries(tasksOfOrders(point)).filter(([, { value }]) => value !== undefined);
  return Object.freeze(Object.fromEntries(said.map(([name, { value }]) => [name, value])));
}

/** A point with a list of tasks. Refused: KEPT_AS_IS, for one that has a task of another kind. */
function withList(point, groupId) {
  const task = get(point, 'task'),
    bare = !isTable(task) || !keys(task).length;
  if (!bare && get(task, 'id') !== 'ComboTask') throw new Refusal('KEPT_AS_IS', { kind: 'group', id: groupId, why: 'task' });
  if (isTable(get(point, ...TASKS))) return point;
  return bare ? setIn(point, ['task'], { id: 'ComboTask', params: { tasks: {} } }) : setIn(point, TASKS, {});
}

/**
 * The table of a group with some of its orders changed, at the first point of its route. An order that is there changes its value and
 * nothing else; one that is not comes after the last task. Refused: NOT_FOR_CATEGORY, KEPT_AS_IS.
 */
export function withOrders({ id, table, category }, orders) {
  const wanted = names.filter((name) => orders[name] !== undefined),
    wrong = wanted.find((name) => !KNOWN[name].for.includes(category));
  if (wrong) throw new Refusal('NOT_FOR_CATEGORY', { field: wrong, category });
  const start = ['route', 'points', 1],
    said = tasksOfOrders(get(table, ...start));
  const next = wanted.reduce(
    (point, name) => {
      if (said[name]) return setIn(point, [...TASKS, said[name].key, ...VALUE], orders[name]);
      if (!isSaid(orders[name])) return point;
      const listed = withList(point, id),
        number = highestOf(keys(get(listed, ...TASKS))) + 1;
      return setIn(listed, [...TASKS, number], orderTask(name, orders[name], number));
    },
    get(table, ...start),
  );
  return setIn(table, start, next);
}
