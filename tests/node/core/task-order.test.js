/** The list of what a point tells a group: the names that its author gave, and the order. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get, list, toJS } from '../../../src/core/lua.js';
import { ENTRIES } from '../../../src/core/entries.js';
import { tasksAt } from '../../../src/core/views.js';
import { indexOf } from '../../../src/core/walk.js';
import { smallStore, textsOf, undoesAll } from './helpers.js';

const AT = { groupId: 13, index: 1 };
const ATTACK = { ...AT, task: 'attackGroup', params: { targetId: 4 } };
const ORBIT = { ...AT, task: 'orbit', params: { pattern: 'circle' } };
const entriesOf = (state) => list(get(indexOf(state.docs.mission.root).groups.get(13).table, 'route', 'points', 2, ...ENTRIES)).map(toJS);
const said = (state) => tasksAt(state, 13, 1).map(({ task, name }) => [task, name]);

test('a task keeps the name that it is given, where the DCS editor writes it, and one that is off stays off', async () => {
  const { store, does } = await smallStore();
  does('add_task', { ...ATTACK, name: 'The tanks first', enabled: false });
  const [entry] = entriesOf(store.state);
  assert.deepEqual([entry.name, entry.enabled, entry.number, entry.id], ['The tanks first', false, 1, 'AttackGroup']);
  // as a screen does it: the task is written again with something else, in its place
  const [{ name, enabled }] = tasksAt(store.state, 13, 1);
  does('apply_batch', {
    label: 'x',
    operations: [
      { op: 'remove_task', input: { ...AT, taskIndex: 0 } },
      { op: 'add_task', input: { ...ATTACK, params: { targetId: 4, weapon: 'guidedBombs' }, position: 0, name, enabled } },
    ],
  });
  const [again] = entriesOf(store.state);
  assert.deepEqual([again.name, again.enabled], ['The tanks first', false]);
  assert.equal(entriesOf(store.state).length, 1);
  does('add_task', { ...ATTACK, until: { durationS: 60 }, name: 'Then stop' });
  assert.deepEqual([entriesOf(store.state)[1].id, entriesOf(store.state)[1].name], ['ControlledTask', 'Then stop']);
});

test('a task that a point has once keeps its name when it is given again', async () => {
  const { store, does } = await smallStore();
  does('set_task', { groupId: 13, task: 'CAS' });
  const cas = { groupId: 13, index: 0, task: 'cas' };
  const { taskIndex } = does('add_task', { ...cas, name: 'Whatever moves' });
  assert.equal(does('add_task', cas).tasks[taskIndex].name, 'Whatever moves');
  assert.equal(does('add_task', { ...cas, name: '' }).tasks[taskIndex].name, null);
});

test('the tasks of a point change places: the numbers follow, and the task itself does not change', async () => {
  const { store, does, refuses } = await smallStore(),
    before = textsOf(store.state);
  does('add_task', { ...ATTACK, name: 'A' });
  does('add_task', { ...ATTACK, name: 'B' });
  does('add_task', { ...ORBIT, name: 'C' });
  const [a] = entriesOf(store.state);
  const { taskIndex, tasks } = does('move_task', { ...AT, taskIndex: 0, toTaskIndex: 1 });
  assert.deepEqual([taskIndex, tasks.map(({ name }) => name)], [1, ['B', 'A', 'C']]);
  assert.deepEqual(entriesOf(store.state)[1], { ...a, number: 2 });
  assert.deepEqual(
    entriesOf(store.state).map(({ number }) => number),
    [1, 2, 3],
  );
  // nothing goes after what never ends, unless it is told when to
  assert.equal(refuses('move_task', { ...AT, taskIndex: 0, toTaskIndex: 2 }, 'NEVER_REACHED').after, 'orbit');
  does('remove_task', { ...AT, taskIndex: 2 });
  does('add_task', { ...ORBIT, until: { durationS: 600 } });
  does('move_task', { ...AT, taskIndex: 2, toTaskIndex: 0 });
  assert.deepEqual(said(store.state), [
    ['orbit', null],
    ['attackGroup', 'B'],
    ['attackGroup', 'A'],
  ]);
  const { state } = store;
  does('move_task', { ...AT, taskIndex: 1, toTaskIndex: 1 });
  assert.equal(store.state, state);
  assert.deepEqual(refuses('move_task', { ...AT, taskIndex: 0, toTaskIndex: 3 }, 'BAD_VALUE'), {
    field: 'toTaskIndex',
    minimum: 0,
    maximum: 2,
  });
  undoesAll(store, before);
});
