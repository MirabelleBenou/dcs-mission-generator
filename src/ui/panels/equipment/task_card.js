/** One thing that a group is told: its sentence, and, once touched, all that can be set of it. */
import { COMMANDS, JOBS } from '../../../core/jobs.js';
import { tasksAt } from '../../../core/views.js';
import { el } from '../../dom.js';
import { t } from '../../i18n.js';
import { button, note, section, select, textField, tick } from '../../kit.js';
import { grip } from '../../sortable.js';
import { act, tryTo } from '../run.js';
import { hourField } from './hours.js';
import { optionalNumber, paramFields } from './task_fields.js';
import { detailsOf, isSeen, pointName, sentenceOf } from './words.js';

/** The one that is open: `<group> <point> <place in its list>`. */
export const openTask = { key: null };

/**
 * @param {import('../../app.js').App} app
 * @param {import('../../../core/views.js').GroupView} group
 * @param {{ entry: Object, index: number, taskIndex: number, count: number, move: (from: number, to: number) => void }} place
 *   `entry`: as `tasksAt` gives it; `count`: how many the point has
 */
export function taskCard(app, group, place) {
  const { entry, index, taskIndex, count } = place, { state } = app.store;
  const key = `${group.id} ${index} ${taskIndex}`, open = openTask.key === key, details = detailsOf(state, entry);
  const head = el('button', { type: 'button', class: 'mg-task-head', name: `task.${index}.${taskIndex}`, 'aria-expanded': String(open),
    onclick: () => {
      openTask.key = open ? null : key;
      app.show(app.panel);
    } }, el('span', {}, sentenceOf(state, group, entry)), details.length > 0 && el('small', {}, details.join(' · ')));
  return el('li', { class: 'mg-task' }, el('div', { class: 'mg-task-line' }, count > 1 && grip(t('task.drag')), head),
    open && el('div', { class: 'mg-task-body' }, ...settings(app, group, place)));
}

function settings(app, group, place) {
  const { entry, index, taskIndex, count, move } = place, { task, until, when } = entry;
  const step = (way, name) => button({ label: t(`task.${name}`), icon: way < 0 ? 'up' : 'down', name: `task.${name}`,
    disabled: taskIndex + way < 0 || taskIndex + way >= count, onClick: () => move(taskIndex, taskIndex + way) });
  const order = count > 1 && el('div', { class: 'mg-row' }, step(-1, 'earlier'), step(1, 'later'));
  const remove = button({ label: t('task.remove'), icon: 'trash', name: 'task.remove', onClick: () => {
    openTask.key = null;
    act(app, 'remove_task', { groupId: group.id, index, taskIndex }, 'op.removeTask');
  } });
  if (entry.option) return [note(t('task.isOption')), order, remove];
  // what we cannot write again as it was is only shown: changing one thing would lose the rest
  if (!task || until?.other || when?.other) return [note(t('task.kept')), order, remove];
  const again = changer(app, group, place);
  return [
    ...paramFields(app, group, { entry, index, change: params => again({ params: { ...entry.params, ...params } }) }),
    group.route.length > 1 && select({ label: t('task.point'), name: 'task.point', value: String(index),
      options: group.route.map((_, i) => ({ value: String(i), label: pointName(group, i) })),
      onChange: value => again({}, Number(value)) }),
    conditions(app, entry, again),
    // only a file has tasks that are switched off: one that is not to be done is otherwise taken away
    !entry.enabled && tick({ label: t('task.enabled'), name: 'task.enabled', value: false, onChange: on => { again({ enabled: on }); } }),
    !isSeen(task) && note(t('task.unseen.text')),
    order, remove,
  ];
}

const MINUTE_S = 60;

/** When it stops, and on what condition it starts. Those that nobody set stay out of sight. */
function conditions(app, { task, until, when }, again) {
  const stop = change => again({ until: { ...until, ...change } }), start = change => again({ when: { ...when, ...change } });
  const flag = (name, value, change) => textField({ label: t(`task.${name}`), name: `task.${name}`, value: value ?? '',
    check: typed => change({ flag: typed.trim() || undefined }), onChange: () => {} });
  const { takesTime } = JOBS[task];
  const fields = [
    takesTime && optionalNumber({ label: t('task.duration'), name: 'task.duration', unit: 'min', min: .1, placeholder: '',
      value: until?.durationS && Math.round(until.durationS / 6) / 10,
      onChange: minutes => stop({ durationS: minutes === undefined ? undefined : Math.max(1, Math.round(minutes * MINUTE_S)) }) }),
    takesTime && hourField(app, { label: t('task.atS'), name: 'task.atS', value: until?.atS, onChange: atS => stop({ atS }) }),
    !COMMANDS.includes(task) && flag('stopFlag', until?.flag, stop),
    optionalNumber({ label: t('task.chancePct'), name: 'task.chancePct', unit: '%', min: 1, max: 100, placeholder: '',
      value: when?.chancePct,
      onChange: chancePct => start({ chancePct: chancePct === undefined ? undefined : Math.round(chancePct) }) }),
    flag('startFlag', when?.flag, start),
  ];
  const set = [until?.durationS, until?.atS, until?.flag, when?.chancePct, when?.flag].filter(Boolean).length;
  return section({ id: 'task.conditions', title: t('task.conditions'), open: false, summary: set ? String(set) : t('task.conditions.none'),
    body: () => [el('div', { class: 'mg-two' }, ...fields)] });
}

const without = things => Object.fromEntries(Object.entries(things ?? {}).filter(([, value]) => value !== undefined));

/** Writes the task again with something else, in its place or at another point: one step of undo. */
function changer(app, group, { entry, index, taskIndex }) {
  return (changes, to = index) => {
    const { params, until, when, name, enabled } = { ...entry, ...changes }, [stop, start] = [until, when].map(without);
    const isThere = to === index;
    const operations = [
      { op: 'remove_task', input: { groupId: group.id, index, taskIndex } },
      { op: 'add_task', input: { groupId: group.id, index: to, task: entry.task, params: without(params),
        ...(isThere && { position: taskIndex }), ...(name && { name }), ...(!enabled && { enabled }),
        ...(Object.keys(stop).length && { until: stop }), ...(Object.keys(start).length && { when: start }) } },
    ];
    const why = tryTo(app, 'apply_batch', { label: 'op.task', operations }, 'op.task');
    if (!why && !isThere) {
      openTask.key = `${group.id} ${to} ${tasksAt(app.store.state, group.id, to).length - 1}`;
      app.show(app.panel);
    }
    return why;
  };
}
