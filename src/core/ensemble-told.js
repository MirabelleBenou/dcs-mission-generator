/**
 * What the groups of an ensemble are told where they start, besides their orders: a radar that warns its side, what they may fire at, a
 * place to fire on, the beacons of a ship. What names something that is not in the ensemble stays behind: a target, a helicopter that is
 * waited for, a flag of the triggers, a script.
 *
 * @typedef {{ task: string, params: object, spot?: { ahead: number, right: number }, until?: { durationS?: number, atS?: number },
 *   when?: { chancePct?: number }, name?: string, enabled?: boolean }} ToldTask
 * @typedef {{ warns?: boolean, link?: boolean, options?: Object<string, string | number | boolean>, tasks?: ToldTask[] }} Told
 *   `warns`: it tells its whole side what it sees; `link`: it is on the data link, or is told not to be
 */
import { fromJS, get, setIn } from './lua.js';
import { command, deedOf, entriesOf, withEntries } from './entries.js';
import { freeLink, groundActions } from './tasks.js';
import { ordersOf } from './orders.js';
import { problemWith } from './schema.js';
import { findGroup } from './edit.js';
import { mayDo } from './jobs.js';
import { optionsFor } from './options.js';
import { withRoot } from './state.js';
import { tasksAt } from './views.js';
import { FORMS } from './ops/job-forms.js';
import { addTask, setAiOption } from './ops/jobs.js';

/** What a group can be told again anywhere. */
const KEPT = ['hold', 'fireAtPoint', 'setFrequency', 'tacan', 'icls', 'link4', 'acls'];
const WARNS = 'EWR', LINK = 'EPLRS', MOST_TASKS = 50, FURTHEST_M = 100000;
const HERE = { x: 0, y: 0 };

const shape = (required, properties) => ({ type: 'object', properties, required, additionalProperties: false });
const METRES = { type: 'number', minimum: -FURTHEST_M, maximum: FURTHEST_M }, SECONDS = { type: 'integer', minimum: 1 };
const COMMON = { task: { enum: KEPT }, params: { type: 'object' }, until: shape([], { durationS: SECONDS, atS: SECONDS }),
  when: shape([], { chancePct: { type: 'integer', minimum: 1, maximum: 100 } }), name: { type: 'string' }, enabled: { type: 'boolean' } };
const toldWith = place => shape([], { warns: { type: 'boolean' }, link: { type: 'boolean' }, options: { type: 'object' },
  tasks: { type: 'array', maxItems: MOST_TASKS, items: shape(['task', 'params'], { ...COMMON, ...place }) } });
/** In an ensemble, a place to fire on is a `spot`; for `place_ensemble`, it is among the params as for `add_task`. */
export const TOLD = toldWith({ spot: shape(['ahead', 'right'], { ahead: METRES, right: METRES }) });
export const TOLD_THERE = toldWith({});

/** Is it something that such a group can be told? @param {Told} told  from a file: in the form of `TOLD` */
export function isTellable({ options = {}, tasks = [] }, category) {
  const known = new Map(optionsFor(category).map(one => [one.option, one]));
  return Object.entries(options).every(([name, value]) => known.has(name) && takes(known.get(name), value))
    && tasks.every(({ task, params, spot }, i) => mayDo(task, category) && isComplete(task, params, spot)
      && !(i && isEndless(tasks[i - 1])));
}

/** What comes after is never reached. */
const isEndless = ({ task, until }) => task === 'hold' && !(until && Object.keys(until).length);

function takes({ values, range }, value) {
  if (values) return values.includes(value);
  return range ? Number.isFinite(value) && value >= range[0] && value <= range[1] : typeof value === 'boolean';
}

const isComplete = (task, params, spot) => !('pos' in params)
  && !problemWith(FORMS[task].params, { ...params, ...(spot && { pos: HERE }) });

/** What is left out of a condition: the flags, which are those of the triggers, and what we do not read. */
const isOurs = said => said === null || (said.flag === undefined && !said.other);

/**
 * What a group is told where it starts, as it can be kept.
 * @param {(place: { x: number, y: number }) => { ahead: number, right: number }} from
 * @returns {{ told: Told, isWhole: boolean }}  `isWhole`: nothing stays behind
 */
export function toldAt(state, { id, category, units }, from) {
  const all = tasksAt(state, id, 0), { table } = findGroup(state, id), told = { options: {}, tasks: [] };
  const point = get(table, 'route', 'points', 1), entries = entriesOf(point), orders = ordersOf(point, category);
  const auto = groundActions(units.map(({ type }) => type)).length > 0;
  let isWhole = true;
  for (const [i, { task, params, option, value, dcs, until, when, name, enabled }] of all.entries()) {
    const { pos, ...more } = params, spot = pos && from(pos), same = { ...(name && { name }), ...(!enabled && { enabled }) };
    if (dcs === WARNS && enabled) told.warns = !auto;
    else if (dcs === LINK && enabled) told.link = get(deedOf(entries[i]).params, 'value') === true;
    else if (isSaid(orders, { option, dcs }) || (option && value === null)) continue;
    else if (option && enabled && isTellable({ options: { [option]: value } }, category)) told.options[option] = value;
    else if (KEPT.includes(task) && isOurs(until) && isOurs(when) && isNear(spot)
      && isTellable({ tasks: [...told.tasks, { task, params: more, spot, until }] }, category)) {
      told.tasks.push({ task, params: more, ...(spot && { spot }), ...(until && { until }), ...(when && { when }), ...same });
    } else if (enabled) isWhole = false;
  }
  return { told: withoutEmpty(told), isWhole };
}

const COMMANDS_OF_ORDERS = { SetImmortal: 'immortal', SetInvisible: 'invisible' };
/** An order is kept by itself: `orders` of the group. An option without a value, as some files have, says nothing. */
const isSaid = (orders, { option, dcs }) => (option ?? COMMANDS_OF_ORDERS[dcs]) in orders;
const isNear = spot => !spot || [spot.ahead, spot.right].every(metres => Math.abs(metres) <= FURTHEST_M);
const withoutEmpty = ({ warns, link, options, tasks }) => ({ ...(warns && { warns }), ...(link !== undefined && { link }),
  ...(Object.keys(options).length && { options }),
  ...(tasks.length && { tasks }) });

/**
 * The state where a group that was just put is told all this where it starts. Refused: OUTSIDE_THEATRE for a place to fire on.
 * @param {object} told  in the form of `TOLD_THERE`
 */
export function withTold(ctx, state, groupId, { warns, link, options = {}, tasks = [] }) {
  const put = table => withRoot(state, 'mission', setIn(state.docs.mission.root, findGroup(state, groupId).path, table));
  const first = [warns && { id: WARNS, params: {} },
    link !== undefined && command(LINK, { value: link, groupId: freeLink(state, false, groupId) })].filter(Boolean);
  let now = first.length ? put(toldFirst(findGroup(state, groupId).table, groupId, first)) : state;
  const run = (op, input) => { ({ state: now } = op.run({ ...ctx, state: now }, { groupId, index: 0, ...input })); };
  for (const [option, value] of Object.entries(options)) run(setAiOption, { option, value });
  for (const task of tasks) run(addTask, task);
  // it stays new: nothing is there to be put back as it was
  return put(findGroup(now, groupId).table);
}

function toldFirst(table, groupId, deeds) {
  const start = ['route', 'points', 1], point = get(table, ...start);
  const entries = deeds.map(deed => fromJS({ number: 0, auto: false, enabled: true, ...deed }));
  return setIn(table, start, withEntries(point, [...entries, ...entriesOf(point)], groupId));
}
