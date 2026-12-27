/** What a group is told at a point of its route: things to do, one after the other, and how to behave from there on. */
import { fromJS, get, list, relist, setIn } from '../lua.js';
import { findGroup, saveGroup } from '../edit.js';
import { command, entriesOf, withEntries } from '../entries.js';
import { COMMANDS, JOBS, JOB_NAMES, dcsNameOf, entryView, isEndless, jobOf, mayDo } from '../jobs.js';
import { OPTION_NAMES, optionsOf, withOption } from '../options.js';
import { pointsOf } from '../route.js';
import { problemWith } from '../schema.js';
import { typeInfo } from '../tables.js';
import { Refusal } from '../refusal.js';
import { FORMS } from './job-forms.js';
import { ID, NAME, REFUSALS, TITLE, YES_NO, defineOp, fields } from './define.js';

const PLACE = { type: 'integer', minimum: 0 };
/** `atS`: at this hour, in seconds from the start of the mission, however late the group came. */
const UNTIL = fields({ 'durationS?': { type: 'integer', minimum: 1 }, 'atS?': { type: 'integer', minimum: 1 }, 'flag?': NAME }),
  WHEN = fields({ 'flag?': NAME, 'chancePct?': { type: 'integer', minimum: 1, maximum: 100 } });
const NO_POINT = { code: 'BAD_VALUE', when: 'no point has this index, or the point has no such task' };
const TASKS = 'what the point tells the group now: `[{ task, params, option, value, dcs, name, auto, enabled, until, when }]`';

/** The schema of `params` for each task, as plain JSON: `add_task` says a word for all, the rest is here. */
export const taskParams = () => Object.fromEntries(JOB_NAMES.map((job) => [job, FORMS[job].params]));

/** The point of a group, with the way to it. Refused: NOT_FOUND, NOT_FOR_CATEGORY for a static, BAD_VALUE. */
function pointOf(state, groupId, index) {
  const placement = findGroup(state, groupId),
    points = pointsOf(placement.table);
  if (placement.category === 'static') throw new Refusal('NOT_FOR_CATEGORY', { field: 'task', category: 'static' });
  if (index >= points.length) throw new Refusal('BAD_VALUE', { field: 'index', minimum: 0, maximum: points.length - 1 });
  return { placement, point: points[index], points };
}

/** Puts the point back, and says what it tells now. */
function savePoint(state, placement, index, point) {
  const way = ['route', 'points'],
    points = get(placement.table, ...way),
    table = setIn(placement.table, way, relist(points, list(points).with(index, point))),
    next = saveGroup(state, placement, table);
  return {
    state: next,
    changed: [{ kind: 'group', id: placement.id }],
    tasks: entriesOf(point).map((entry) => entryView(entry, placement.category)),
  };
}

/** Refuses what the group cannot be told: DCS would take it away when its editor opens the mission. */
function requireMayDo(tables, { category, table }, job) {
  const task = get(table, 'task');
  if (mayDo(job, category, task)) return;
  if (!JOBS[job].for.includes(category)) throw new Refusal('NOT_FOR_CATEGORY', { field: 'task', task: job, category });
  const can = typeInfo(tables, category, get(table, 'units', 1, 'type'))?.tasks ?? [];
  throw new Refusal('TASK_NOT_FOR_ROLE', { task: job, has: task, tasks: can.filter((other) => mayDo(job, category, other)) });
}

/** Refuses parameters that are missing or wrong. MISSING_TARGET when it is what the task is about. */
function requireParams(job, params) {
  const problem = problemWith(FORMS[job].params, params, 'params');
  if (!problem) return;
  const { field } = problem.params,
    target = ['targetId', 'unitId', 'airbaseId', 'pos', 'groupIds'].find((name) => field === `params.${name}`);
  if (problem.code === 'MISSING_FIELD' && target) throw new Refusal('MISSING_TARGET', { task: job, field: target });
  throw new Refusal(problem.code, problem.params);
}

/** Around what is to be done: when to stop, and on what condition it starts. */
function controlled(deed, until, when) {
  const stopCondition = until && { time: until.atS, duration: until.durationS, userFlag: until.flag },
    condition = when && { probability: when.chancePct, userFlag: when.flag };
  if (!stopCondition && !condition) return deed;
  return { id: 'ControlledTask', params: { task: deed, ...(condition && { condition }), ...(stopCondition && { stopCondition }) } };
}

/** The name that its author gave to an entry, and whether it is on: what is not said is as before. */
function labelled(entry, before, { name = get(before, 'name'), enabled = get(before, 'enabled') !== false }) {
  return { ...entry, enabled, ...(name && { name }) };
}

/** Refuses a list where something comes after what never ends, unless it was so already. */
function requireReached(before, after, category) {
  const stuckAt = (entries) => entries.findIndex((entry) => isEndless(entry, category)),
    [was, is] = [before, after].map((entries) => (stuckAt(entries) < 0 ? 0 : entries.length - 1 - stuckAt(entries)));
  if (is > was) throw new Refusal('NEVER_REACHED', { after: jobOf(after[stuckAt(after)], category), taskIndex: stuckAt(after) });
}

export const addTask = defineOp({
  name: 'add_task',
  touches: true,
  summary: 'Tells a group to do something at a point of its route: attack, orbit, escort, land… `params` depends on the task.',
  input: fields({
    groupId: ID,
    index: PLACE,
    task: { enum: JOB_NAMES },
    'params?': { type: 'object' },
    'position?': PLACE,
    'until?': UNTIL,
    'when?': WHEN,
    'name?': TITLE,
    'enabled?': YES_NO,
  }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.notForCategory,
    REFUSALS.outside,
    REFUSALS.badGround,
    NO_POINT,
    {
      code: 'TASK_NOT_FOR_ROLE',
      when: 'the task of the flight does not allow it; `tasks` gives those that would, to be set with `set_task`',
    },
    { code: 'MISSING_TARGET', when: 'the task needs a target; `field` says which' },
    { code: 'WRONG_TARGET', when: 'of the wrong side, or not of a kind that this can be done to; `why` says which' },
    { code: 'NEVER_REACHED', when: 'it would come after something that never ends; `until` ends it' },
    { code: 'FEW_POINTS', when: 'an orbit between two points, at the last one' },
    { code: 'NEED_HEIGHT', when: 'an orbit without `altM` where the height of the ground is not known' },
    { code: 'NO_BEACON', when: 'the aircraft has no beacon for others to find it' },
    { code: 'BAD_FREQUENCY', when: 'no radio of the aircraft has this frequency' },
    { code: 'NOT_FOR_COUNTRY', when: 'DCS gives no forward controller to this country' },
    { code: 'UNKNOWN_TYPE', when: 'no helicopter has this type, for the one that troops wait for' },
  ],
  returns: { taskIndex: 'the place of the task in the list of the point, from 0', tasks: TASKS },
  run(ctx, { groupId, index, task, params = {}, position, until, when, name, enabled }) {
    const { state, tables } = ctx,
      { placement, point, points } = pointOf(state, groupId, index),
      { category } = placement,
      entries = entriesOf(point);
    requireMayDo(tables, placement, task);
    requireParams(task, params);
    const orderly = COMMANDS.includes(task);
    if (until && orderly) throw new Refusal('BAD_VALUE', { field: 'until', task });
    if (position > entries.length) throw new Refusal('BAD_VALUE', { field: 'position', minimum: 0, maximum: entries.length });
    const made = FORMS[task].make({ ctx, placement, point, index }, params),
      { id, key } = { id: dcsNameOf(task, category), key: JOBS[task].key };
    const isCommand = orderly && id !== 'GoToWaypoint',
      deed = isCommand ? command(id, made) : { id, ...(key && { key }), params: made };
    const there = JOBS[task].once ? entries.findIndex((one) => jobOf(one, category) === task) : -1,
      entry = fromJS(
        labelled({ number: 0, auto: false, enabled: true, ...controlled(deed, until, when) }, entries[there], { name, enabled }),
      ),
      taskIndex = there >= 0 ? there : (position ?? entries.length),
      next = there >= 0 ? entries.with(there, entry) : entries.toSpliced(taskIndex, 0, entry);
    requireReached(entries, next, category);
    const stuck = points.slice(0, index).findIndex((earlier) => entriesOf(earlier).some((one) => isEndless(one, category)));
    if (stuck >= 0) throw new Refusal('NEVER_REACHED', { index: stuck });
    return { ...savePoint(state, placement, index, withEntries(point, next, groupId)), taskIndex };
  },
});

export const removeTask = defineOp({
  name: 'remove_task',
  touches: true,
  summary: 'Takes away a task of a point, or without `taskIndex` all those that DCS did not put there by itself.',
  input: fields({ groupId: ID, index: PLACE, 'taskIndex?': PLACE }),
  refuses: [REFUSALS.notFound, REFUSALS.notForCategory, NO_POINT],
  returns: { tasks: TASKS },
  run({ state }, { groupId, index, taskIndex }) {
    const { placement, point } = pointOf(state, groupId, index),
      entries = entriesOf(point);
    if (taskIndex >= entries.length) throw new Refusal('BAD_VALUE', { field: 'taskIndex', minimum: 0, maximum: entries.length - 1 });
    const left = entries.filter((entry, i) => (taskIndex === undefined ? get(entry, 'auto') === true : i !== taskIndex));
    return savePoint(state, placement, index, withEntries(point, left, groupId));
  },
});

export const moveTask = defineOp({
  name: 'move_task',
  touches: true,
  summary: 'Puts a task of a point at another place in its list: DCS does them from the first to the last.',
  input: fields({ groupId: ID, index: PLACE, taskIndex: PLACE, toTaskIndex: PLACE }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.notForCategory,
    NO_POINT,
    { code: 'NEVER_REACHED', when: 'something would come after what never ends' },
  ],
  returns: { taskIndex: 'the place of the task now', tasks: TASKS },
  run({ state }, { groupId, index, taskIndex, toTaskIndex }) {
    const { placement, point } = pointOf(state, groupId, index),
      entries = entriesOf(point);
    for (const [field, value] of Object.entries({ taskIndex, toTaskIndex }))
      if (value >= entries.length) throw new Refusal('BAD_VALUE', { field, minimum: 0, maximum: entries.length - 1 });
    const next = entries.toSpliced(taskIndex, 1).toSpliced(toTaskIndex, 0, entries[taskIndex]);
    requireReached(entries, next, placement.category);
    return { ...savePoint(state, placement, index, withEntries(point, next, groupId)), taskIndex: toTaskIndex };
  },
});

export const setAiOption = defineOp({
  name: 'set_ai_option',
  touches: true,
  summary: 'Tells a group how to behave from a point on, the start if none is given; null takes the option away.',
  input: fields({ groupId: ID, option: { enum: OPTION_NAMES }, value: { type: ['string', 'number', 'boolean', 'null'] }, 'index?': PLACE }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.notForCategory,
    NO_POINT,
    { code: 'OPTION_NOT_FOR_CATEGORY', when: 'such a group cannot be told this; `options` gives what it can be told' },
  ],
  returns: { options: 'what the point tells, by option', tasks: TASKS },
  run({ state }, { groupId, option, value, index = 0 }) {
    const { placement, point } = pointOf(state, groupId, index),
      next = withOption(point, option, value, placement.category, groupId);
    return { ...savePoint(state, placement, index, next), options: optionsOf(next, placement.category) };
  },
});
