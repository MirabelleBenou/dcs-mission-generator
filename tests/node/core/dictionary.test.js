import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get, list } from '../../../src/core/lua.js';
import { groupById } from '../../../src/core/views.js';
import { indexOf } from '../../../src/core/walk.js';
import { missionFiles, smallStore } from './helpers.js';

const group = (id) => ({ kind: 'group', id });
const TANKS = { side: 'red', country: 'USSR', pos: { x: 1000, y: 2000 }, units: [{ type: 'T-55', count: 2 }], name: 'Tanks' };
const tableOf = (state, id) => indexOf(state.docs.mission.root).groups.get(id).table;
const textOf = (state, key) => get(state.docs.dictionary.root, key);

/** The small mission as an editor from before version 19 would have saved it. */
function oldMission() {
  const { mission } = missionFiles();
  return smallStore({ changes: { mission: mission.replace(/\["version"\] = \d+/, '["version"] = 18') } });
}

test('in a mission from before version 19, new names are keys of the dictionary, as in the editor of that time', async () => {
  const { store, does } = await oldMission();
  const { groupId } = does('add_group', { ...TANKS, route: [{ pos: { x: 5000, y: 0 }, name: 'Ford' }] });
  const table = tableOf(store.state, groupId),
    names = [get(table, 'name'), ...list(get(table, 'units')).map((u) => get(u, 'name')), get(table, 'route', 'points', 2, 'name')];
  assert.deepEqual(
    names.map((key) => key.replace(/\d+$/, '')),
    ['DictKey_GroupName_', 'DictKey_UnitName_', 'DictKey_UnitName_', 'DictKey_WptName_'],
  );
  assert.equal(new Set(names).size, 4);
  assert.deepEqual(
    names.map((key) => textOf(store.state, key)),
    ['Tanks', 'Tanks-1', 'Tanks-2', 'Ford'],
  );
  const view = groupById(store.state, groupId);
  assert.deepEqual([view.name, view.units[1].name, view.route[1].name], ['Tanks', 'Tanks-2', 'Ford']);
});

test('in such a mission, a name that is changed or that comes later is a key too, and the others stay as they are', async () => {
  const { store, does } = await oldMission();
  does('set_group', { groupId: 5, name: 'Second line' });
  does('add_unit', { groupId: 5, name: 'One more' });
  does('set_waypoint', { groupId: 5, index: 0, name: 'Here' });
  const table = tableOf(store.state, 5),
    units = list(get(table, 'units')).map((u) => get(u, 'name'));
  assert.equal(textOf(store.state, get(table, 'name')), 'Second line');
  assert.equal(textOf(store.state, units.at(-1)), 'One more');
  assert.ok(units.slice(0, -1).every((name) => !name.startsWith('DictKey_')));
  assert.equal(textOf(store.state, get(table, 'route', 'points', 1, 'name')), 'Here');
});

test('such a mission says that it should go through the DCS editor first', async () => {
  const { does } = await oldMission();
  const [old] = does('describe_mission', {}).warnings;
  assert.deepEqual([old.code, old.params], ['OLD_VERSION', { version: 18, namesInFull: 19 }]);
  const { does: recent } = await smallStore();
  assert.ok(recent('describe_mission', {}).warnings.every(({ code }) => code !== 'OLD_VERSION'));
});

test('a copy does not share the names of the points of the first', async () => {
  const { store, does } = await smallStore();
  const [copy] = does('duplicate_objects', { refs: [group(3)], to: { x: -10000, y: 70000 } }).created;
  does('set_waypoint', { groupId: copy.id, index: 1, name: 'Ford' });
  assert.deepEqual(
    [3, copy.id].map((id) => groupById(store.state, id).route[1].name),
    ['Bridge', 'Ford'],
  );
});
