/** What a group is told along its route: a list of sentences, point by point, and one list to add another. */
import { roleFor, targetKind } from '../../../core/job-roles.js';
import { strangeTo } from '../../../core/jobs.js';
import { loadTables } from '../../../core/tables.js';
import { withoutCabin } from '../../../core/transport.js';
import { groupById, tasksAt } from '../../../core/views.js';
import { el } from '../../dom.js';
import { t } from '../../i18n.js';
import { note, section, select } from '../../kit.js';
import { sortable } from '../../sortable.js';
import { anyTypeName, taskName } from '../../words.js';
import { act, tryTo } from '../run.js';
import { ASKED, FAMILIES, givingOf, suggestions } from './jobs.js';
import { pickTarget } from './target.js';
import { openTask, taskCard } from './task_card.js';
import { isSeen, pointName, sentenceOf } from './words.js';

/** @param {import('../../app.js').App} app @param {import('../../../core/views.js').GroupView} group */
export function tasksSection(app, group) {
  const { state } = app.store, points = group.route.map((_, index) => tasksAt(state, group.id, index));
  const told = points.flat().filter(({ auto }) => !auto);
  return section({ id: 'group.tasks', title: t('tasks.title'), open: false, body: () => tasksBody(app, group, points),
    summary: told.length === 1 ? sentenceOf(state, group, told[0]) : told.length ? t('tasks.count', { n: told.length })
      : t('tasks.none') });
}

function tasksBody(app, group, points) {
  const listOf = (entries, index) => {
    const move = mover(app, group, index), place = (entry, taskIndex) => ({ entry, index, taskIndex, count: entries.length, move });
    return sortable(el('ol', { class: 'mg-tasks' }, ...entries.map((entry, i) => taskCard(app, group, place(entry, i)))), move);
  };
  const lists = points.flatMap((entries, index) => (entries.length
    ? [el('h4', { class: 'mg-task-point' }, pointName(group, index)), listOf(entries, index)] : []));
  return [adder(app, group), noCabin(group), note(t('tasks.unseen.text')), ...lists, note(t('tasks.text'))].filter(Boolean);
}

/** Why « Embarquer » is not in the list of a helicopter. */
function noCabin({ category, units }) {
  const type = category === 'helicopter' ? withoutCabin(loadTables(), units.map(one => one.type)) : undefined;
  return type !== undefined && note(t('tasks.noCabin', { type: anyTypeName(type) }));
}

/** DCS does the tasks of a point one after the other: another order. The one that is open stays open. */
const mover = (app, { id }, index) => (from, to) => {
  const { key } = openTask, [groupId, point, place] = (key ?? '').split(' ').map(Number);
  if (groupId === id && point === index) openTask.key = `${id} ${index} ${placeAfter(place, from, to)}`;
  if (!act(app, 'move_task', { groupId: id, index, taskIndex: from, toTaskIndex: to }, 'op.moveTask')) openTask.key = key;
};

const placeAfter = (place, from, to) => {
  if (place === from) return to;
  return place + Number(place < from && place >= to) - Number(place > from && place <= to);
};

/**
 * The list of what can be added. The sentences that fit this mission come whole; the others ask for their target on the map. What the
 * flight can only do in another role says which one, and changes it by the same gesture: DCS takes away what its role does not allow.
 */
function adder(app, group) {
  const { state } = app.store, tables = loadTables();
  const roleOf = (job, params) => roleFor(tables, state, group, job, params ? targetKind(tables, state, params) : null);
  const types = group.units.map(({ type }) => type);
  const can = (job, params) => roleOf(job, params) !== undefined && strangeTo(tables, job, types) === undefined;
  const line = ({ job, params }) => {
    const role = roleOf(job, params), text = params ? sentenceOf(state, group, { task: job, params }) : t(`job.${job}.ask`);
    const words = isSeen(job) ? text : t('tasks.unseen', { task: text });
    return { value: JSON.stringify({ job, params }), label: role ? t('tasks.inRole', { task: words, role: taskName(role) })
      : words, role };
  };
  const ready = suggestions(state, group, can).map(line), all = Object.entries(FAMILIES)
    .map(([family, jobs]) => ({ group: t(`tasks.${family}`), options: jobs.filter(job => can(job)).map(job => line({ job })) }));
  const now = all.map(({ group: title, options }) => ({ group: title, options: options.filter(({ role }) => !role) }));
  const later = { group: t('tasks.otherRole'), options: all.flatMap(({ options }) => options.filter(({ role }) => role)) };
  return select({ label: t('tasks.add'), name: 'tasks.add', search: true, value: '',
    options: [{ value: '', label: t('tasks.choose') },
      ...[{ group: t('tasks.ready'), options: ready }, ...now, later].filter(({ options }) => options.length)],
    onChange: value => {
      if (!value) return '';
      const { job, params } = JSON.parse(value), field = ASKED[job];
      if (params || !field) return give(app, group, job, params);
      pickTarget(app, job, field, picked => give(app, group, job, { [field]: picked }));
      return '';
    } });
}

/** Gives a task, and opens it: what it starts from can be changed at once. @returns {string} the reason of a refusal, or '' */
function give(app, { id }, job, target = {}) {
  const { store, session } = app, group = groupById(store.state, id);
  if (!group) return t('refusal.NOT_FOUND');
  const { role, index, operations } = givingOf(loadTables(), store, group, job, target, session.selection.get()?.point ?? null);
  if (role === undefined) return t('tasks.noRole');
  const why = tryTo(app, 'apply_batch', { label: 'op.addTask', operations }, 'op.addTask');
  if (why) return why;
  openTask.key = `${id} ${index} ${tasksAt(store.state, id, index).findLastIndex(({ task }) => task === job)}`;
  app.show(app.panel);
  // once the finger has left the map, and the panel is written for the last time
  setTimeout(() => document.querySelector('.mg-task-head[aria-expanded=true]')?.scrollIntoView({ block: 'start' }));
  return '';
}
