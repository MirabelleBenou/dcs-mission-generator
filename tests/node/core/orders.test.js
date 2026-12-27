import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get, keys, list, removeIn, setIn, toJS } from '../../../src/core/lua.js';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { withRoot } from '../../../src/core/state.js';
import { groupById } from '../../../src/core/views.js';
import { indexOf } from '../../../src/core/walk.js';
import { changedLines, smallStore, textsOf, undoesAll } from './helpers.js';

const TANKS = { side: 'red', country: 'USSR', pos: { x: 1000, y: 2000 }, units: [{ type: 'T-55', count: 2 }] };
const ALL = { roe: 3, dispersalS: 60, alarm: 2, immortal: true, invisible: true };
const tasksOf = (state, id) => get(indexOf(state.docs.mission.root).groups.get(id).table, 'route', 'points', 1, 'task', 'params', 'tasks');
const command = (number, action) => ({ number, auto: false, enabled: true, id: 'WrappedAction', params: { action } });

/** The small mission with something else in the first point of a group, at this path from the point; undefined takes it away. */
async function withFirstPoint(groupId, path, value) {
  const scene = await smallStore(),
    { root } = scene.store.state.docs.mission,
    full = [...indexOf(root).groups.get(groupId).path, 'route', 'points', 1, ...path];
  scene.store.replace(withRoot(scene.store.state, 'mission', value === undefined ? removeIn(root, full) : setIn(root, full, value)), 'x');
  return scene;
}

test('an order that is there changes its value, and nothing else in the file', async () => {
  const { store, does } = await smallStore(),
    before = textsOf(store.state);
  const { group } = does('set_group', { groupId: 3, orders: { roe: 4 } });
  assert.deepEqual(group.orders, { roe: 4, dispersalS: 120 });
  assert.deepEqual(group.meta, { touched: true });
  assert.deepEqual(changedLines(before.mission, textsOf(store.state).mission), { gone: ['["value"] = 2,'], come: ['["value"] = 4,'] });
  undoesAll(store, before);
});

test('an order that is not there comes after the tasks of the point, which keep their place and their text', async () => {
  const { store, does } = await smallStore(),
    before = textsOf(store.state);
  const { group } = does('set_group', { groupId: 12, orders: { invisible: true, immortal: true } });
  assert.deepEqual(group.orders, { immortal: true, invisible: true });
  assert.deepEqual(changedLines(before.mission, textsOf(store.state).mission).gone, []);
  const again = await openMiz(await saveMiz(store.state)),
    [tanker, link, ...ours] = toJS(tasksOf(again, 12));
  assert.deepEqual([tanker.id, link.params.action.id, link.params.action.params.groupId], ['Tanker', 'EPLRS', 4]);
  // as the DCS editor writes them
  assert.deepEqual(ours, [
    command(3, { id: 'SetImmortal', params: { value: true } }),
    command(4, { id: 'SetInvisible', params: { value: true } }),
  ]);
  undoesAll(store, before);
});

test('an order is the same whether it is given when the group is put or later', async () => {
  const { store, does } = await smallStore();
  const { groupId } = does('add_group', { ...TANKS, orders: ALL });
  does('set_group', { groupId: 5, orders: ALL });
  assert.deepEqual(toJS(tasksOf(store.state, groupId)), toJS(tasksOf(store.state, 5)));
  assert.deepEqual([groupById(store.state, groupId).orders, groupById(store.state, 5).orders], [ALL, ALL]);
  assert.deepEqual(
    toJS(tasksOf(store.state, 5)).map(({ params }) => params.action.params.name ?? params.action.id),
    [0, 8, 9, 'SetImmortal', 'SetInvisible'],
  );
});

test('a group that was never made immortal takes no task to say that it is not', async () => {
  const { store, does } = await smallStore();
  const { groupId } = does('add_group', { ...TANKS, orders: { immortal: false, invisible: false } });
  assert.deepEqual([keys(tasksOf(store.state, groupId)), groupById(store.state, groupId).orders], [[], {}]);
  const { state } = store;
  does('set_group', { groupId, orders: { immortal: false } });
  assert.equal(store.state, state);
  does('set_group', { groupId, orders: { immortal: true } });
  assert.deepEqual(does('set_group', { groupId, orders: { immortal: false } }).group.orders, { immortal: false });
  assert.equal(keys(tasksOf(store.state, groupId)).length, 1);
});

test('a task that is switched off gives no order; of two that give the same, the last counts', async () => {
  const roe = (number, value, enabled) => ({ ...command(number, { id: 'Option', params: { name: 0, value } }), enabled });
  const { store, does } = await withFirstPoint(3, ['task', 'params', 'tasks'], [roe(1, 4, true), roe(2, 3, true), roe(3, 2, false)]);
  assert.deepEqual(groupById(store.state, 3).orders, { roe: 3 });
  does('set_group', { groupId: 3, orders: { roe: 2 } });
  assert.deepEqual(
    list(tasksOf(store.state, 3)).map((task) => get(task, 'params', 'action', 'params', 'value')),
    [4, 0, 2], // the DCS editor says 0 for a ground group that fires at will; its scripts say 2, as we do
  );
  const off = await withFirstPoint(3, ['task', 'params', 'tasks'], [roe(1, 4, false)]);
  off.does('set_group', { groupId: 3, orders: { roe: 2 } });
  assert.deepEqual(
    toJS(tasksOf(off.store.state, 3)).map(({ number, enabled, params }) => [number, enabled, params.action.params.value]),
    [
      [1, false, 4],
      [2, true, 0],
    ],
  );
});

test('the editor writes a dispersal without a value: it is not read as an order, and takes the value it is given', async () => {
  const bare = [command(1, { id: 'Option', params: { name: 8 } })];
  const { store, does } = await withFirstPoint(4, ['task', 'params', 'tasks'], bare);
  assert.deepEqual(groupById(store.state, 4).orders, {});
  assert.deepEqual(does('set_group', { groupId: 4, orders: { dispersalS: 0 } }).group.orders, { dispersalS: 0 });
  assert.equal(keys(tasksOf(store.state, 4)).length, 1);
});

test('orders go to those who can follow them', async () => {
  const { does, refuses } = await smallStore();
  assert.deepEqual(refuses('set_group', { groupId: 11, orders: { roe: 4 } }, 'NOT_FOR_CATEGORY'), { field: 'roe', category: 'plane' });
  assert.equal(refuses('set_group', { groupId: 10, orders: { roe: 4, dispersalS: 5 } }, 'NOT_FOR_CATEGORY').field, 'dispersalS');
  assert.equal(refuses('set_group', { groupId: 6, orders: { immortal: true } }, 'NOT_FOR_CATEGORY').category, 'static');
  assert.deepEqual(does('set_group', { groupId: 10, orders: { roe: 4, alarm: 2 } }).group.orders, { roe: 4, alarm: 2 });
  assert.deepEqual(does('set_group', { groupId: 14, orders: { invisible: true } }).group.orders, { invisible: true });
});

test('a first point without a list of tasks gets one; one with a task of another kind is kept as it is', async () => {
  const none = await withFirstPoint(5, ['task'], undefined);
  none.does('set_group', { groupId: 5, orders: { alarm: 1 } });
  assert.equal(get(tasksOf(none.store.state, 5), 1, 'params', 'action', 'params', 'value'), 1);
  const other = await withFirstPoint(5, ['task'], { id: 'Hold', params: { templateId: '' } });
  assert.equal(other.refuses('set_group', { groupId: 5, orders: { alarm: 1 } }, 'KEPT_AS_IS').why, 'task');
  other.does('set_group', { groupId: 5, hiddenOnMap: true });
});

test('a radar that warns a side has the action that makes it speak, as in the missions of the DCS editor', async () => {
  const { store, does } = await smallStore();
  const warn = { number: 1, auto: true, enabled: true, id: 'EWR', params: {} },
    tasks = (id) => toJS(tasksOf(store.state, id));
  const { groupId } = does('add_group', { ...TANKS, units: [{ type: '1L13 EWR' }], orders: { alarm: 2 } });
  assert.deepEqual(tasks(groupId)[0], warn);
  assert.deepEqual([tasks(groupId)[1].number, groupById(store.state, groupId).orders], [2, { alarm: 2 }]);
  // one that joins a group, or that a vehicle becomes, does the same; and it goes away with the radar
  const { unitId } = does('add_unit', { groupId: 3, type: '55G6 EWR', pos: { x: -10000, y: 49900 } });
  assert.deepEqual(tasks(3)[0], warn);
  assert.deepEqual(groupById(store.state, 3).orders, { roe: 2, dispersalS: 120 });
  does('set_unit', { unitId, type: 'Ural-375' });
  assert.deepEqual(
    tasks(3).map(({ number, id }) => [number, id]),
    [
      [1, 'WrappedAction'],
      [2, 'WrappedAction'],
    ],
  );
});
