/** What a group is told at a point of its route: things to do, one after the other, and how to behave from there on. */
import { assign, fromJS, get, list, relist, setIn } from '../lua.js';
import { findGroup, saveGroup } from '../edit.js';
import { command, entriesOf, withConditions, withEntries, withParams } from '../entries.js';
import { COMMANDS, JOBS, JOB_NAMES, dcsNameOf, entryView, isEndless, jobOf, mayDo, strangeTo } from '../jobs.js';
import { OPTION_NAMES, optionsOf, withOption } from '../options.js';
import { pointsOf } from '../route.js';
import { problemWith } from '../schema.js';
import { typeInfo } from '../tables.js';
import { Refusal } from '../refusal.js';
import { FORMS, changedFields, placeFields } from './job-forms.js';
import { ID, NAME, REFUSALS, TITLE, YES_NO, defineOp, fields } from './define.js';

const PLACE = { type: 'integer', minimum: 0 };
/** `atS`: at this hour, in seconds from the start of the mission, however late the group came. */
const UNTIL = fields({ 'durationS?': { type: 'integer', minimum: 1 }, 'atS?': { type: 'integer', minimum: 1 }, 'flag?': NAME }),
  WHEN = fields({ 'flag?': NAME, 'chancePct?': { type: 'integer', minimum: 1, maximum: 100 } });
/** The same for a change: null takes one away. */
const orNull = ({ properties, ...schema }) => ({
  ...schema,
  properties: Object.fromEntries(Object.entries(properties).map(([name, one]) => [name, { ...one, type: [one.type, 'null'] }])),
});
const NO_POINT = { code: 'BAD_VALUE', when: 'no point has this index, or the point has no such task' };
const TASKS = 'what the point tells the group now: `[{ task, params, option, value, dcs, name, auto, enabled, until, when }]`';

/** The schema of `params` for each task, as plain JSON: `add_task` says a word for all, the rest is here. */
export const taskParams = () => Object.fromEntries(JOB_NAMES.map((job) => [job, FORMS[job].params]));

/** The point of a group, with the way to it. Refused: NOT_FOUND, NOT_FOR_CATEGORY for a static, BAD_VALUE. */
function pointOf(state, groupId, index, field = 'index') {
  const placement = findGroup(state, groupId),
    points = pointsOf(placement.table);
  if (placement.category === 'static') throw new Refusal('NOT_FOR_CATEGORY', { field: 'task', category: 'static' });
  if (index >= points.length) throw new Refusal('BAD_VALUE', { field, minimum: 0, maximum: points.length - 1 });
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
  if (!JOBS[job].for.includes(category)) throw new Refusal('NOT_FOR_CATEGORY', { field: 'task', task: job, category });
  const type = strangeTo(tables, job, list(get(table, 'units')).map((unit) => get(unit, 'type')));
  if (type !== undefined) throw new Refusal(JOBS[job].cabin ? 'NO_CABIN' : 'NOT_ON_FOOT', { task: job, type });
  if (mayDo(job, category, task)) return;
  const can = typeInfo(tables, category, get(table, 'units', 1, 'type'))?.tasks ?? [];
  throw new Refusal('TASK_NOT_FOR_ROLE', { task: job, has: task, tasks: can.filter((other) => mayDo(job, category, other)) });
}

/** Refuses parameters that are missing or wrong. MISSING_TARGET when it is what the task is about. */
function requireParams(job, params, schema = FORMS[job].params) {
  const problem = problemWith(schema, params, 'params');
  if (!problem) return;
  const { field } = problem.params,
    target = ['targetId', 'unitId', 'airbaseId', 'pos', 'groupIds'].find((name) => field === `params.${name}`);
  if (problem.code === 'MISSING_FIELD' && target) throw new Refusal('MISSING_TARGET', { task: job, field: target });
  throw new Refusal(problem.code, problem.params);
}

/** The same for some of them: null leaves one out, and those that are not said are not looked at. */
function requireChanges(job, changes) {
  const schema = FORMS[job].params,
    isGone = (name) => changes[name] === null && Object.hasOwn(schema.properties, name),
    set = Object.fromEntries(Object.entries(changes).filter(([name]) => !isGone(name)));
  requireParams(job, set, { ...schema, required: schema.required.filter(isGone) });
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

/** The place of a task that a point has once, or -1. */
const placeOfOnce = (entries, job, category) => (JOBS[job]?.once ? entries.findIndex((one) => jobOf(one, category) === job) : -1);

/** Puts an entry in the list of a point: over that of `there`, else at `position` or at the end. Refused: NEVER_REACHED. */
function putEntry(state, { placement, point, points }, index, entry, there, position) {
  const { category, id } = placement,
    entries = entriesOf(point),
    taskIndex = there >= 0 ? there : (position ?? entries.length),
    next = there >= 0 ? entries.with(there, entry) : entries.toSpliced(taskIndex, 0, entry);
  requireReached(entries, next, category);
  const stuck = points.slice(0, index).findIndex((earlier) => entriesOf(earlier).some((one) => isEndless(one, category)));
  if (stuck >= 0) throw new Refusal('NEVER_REACHED', { index: stuck });
  return { ...savePoint(state, placement, index, withEntries(point, next, id)), taskIndex };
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
    { code: 'NOT_ON_FOOT', when: 'the DCS editor only lets infantry wait for a helicopter; `type` is the first that is not' },
    { code: 'NO_CABIN', when: 'DCS lets nobody climb aboard this type of helicopter' },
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
      at = pointOf(state, groupId, index),
      { placement, point } = at,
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
    const there = placeOfOnce(entries, task, category),
      entry = labelled({ number: 0, auto: false, enabled: true, ...controlled(deed, until, when) }, entries[there], { name, enabled });
    return putEntry(state, at, index, fromJS(entry), there, position);
  },
});

/** The entry with what changes, and the rest as it is. */
function changedEntry(who, isMoved, entry, { params, until, when, name, enabled, auto: staysAuto = false }) {
  const { task, params: now, auto } = entryView(entry, who.placement.category);
  if (params && !task) throw new Refusal('BAD_VALUE', { field: 'params', task: null });
  if (until && (!task || COMMANDS.includes(task))) throw new Refusal('BAD_VALUE', { field: 'until', task });
  let next = entry;
  if (params) requireChanges(task, params);
  if (task && (params || isMoved))
    next = withParams(next, { ...changedFields(who, task, now, params ?? {}), ...(isMoved && placeFields(who, task)) });
  if (until || when) next = withConditions(next, { until, when });
  if (name !== undefined) next = assign(next, { name: name || undefined });
  if (enabled !== undefined) next = assign(next, { enabled });
  // what DCS had put by itself is now that of the user: it no longer goes away
  return auto && (isMoved || next !== entry) ? assign(next, { auto: staysAuto }) : next;
}

export const changeTask = defineOp({
  name: 'change_task',
  touches: true,
  summary: 'Changes a task of a point, or takes it to another point: what is not given stays as the file has it, even what we do not know.',
  input: fields({
    groupId: ID,
    index: PLACE,
    taskIndex: PLACE,
    'toIndex?': PLACE,
    'params?': { type: 'object' },
    'until?': orNull(UNTIL),
    'when?': orNull(WHEN),
    'name?': TITLE,
    'enabled?': YES_NO,
    'auto?': { ...YES_NO, description: 'true: it stays what DCS gives with the task of the flight, and goes away with it' },
  }),
  refuses: addTask.refuses.filter(({ code }) => !['TASK_NOT_FOR_ROLE', 'NOT_ON_FOOT', 'NO_CABIN'].includes(code)),
  returns: { taskIndex: 'the place of the task now', tasks: `${TASKS}; that of \`toIndex\` if there is one` },
  run(ctx, { groupId, index, taskIndex, toIndex = index, ...changes }) {
    const { placement, point } = pointOf(ctx.state, groupId, index),
      { category } = placement,
      entries = entriesOf(point),
      who = { ctx, placement, point: pointOf(ctx.state, groupId, toIndex, 'toIndex').point, index: toIndex };
    if (taskIndex >= entries.length) throw new Refusal('BAD_VALUE', { field: 'taskIndex', minimum: 0, maximum: entries.length - 1 });
    const entry = changedEntry(who, toIndex !== index, entries[taskIndex], changes);
    if (toIndex === index) {
      const next = entries.with(taskIndex, entry);
      requireReached(entries, next, category);
      return { ...savePoint(ctx.state, placement, index, withEntries(point, next, groupId)), taskIndex };
    }
    const { state } = savePoint(ctx.state, placement, index, withEntries(point, entries.toSpliced(taskIndex, 1), groupId)),
      to = pointOf(state, groupId, toIndex);
    return putEntry(state, to, toIndex, entry, placeOfOnce(entriesOf(to.point), jobOf(entry, category), category));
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
