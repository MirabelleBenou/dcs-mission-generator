/** The settings of a group given to others: what cannot be given is not, and what goes away is said. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get, list, removeIn } from '../../../src/core/lua.js';
import { canTake, sectionsOf } from '../../../src/core/ops/settings.js';
import { withRoot } from '../../../src/core/state.js';
import { createStore } from '../../../src/core/store.js';
import { groupById, tasksAt } from '../../../src/core/views.js';
import { indexOf } from '../../../src/core/walk.js';
import { handMadeTerrain, smallStore, tables } from './helpers.js';

const at = (x, y) => ({ x, y });
const terrain = handMadeTerrain();
const TANKS = { side: 'red', country: 'USSR', units: [{ type: 'T-55', count: 2 }] };
const VIPER = { side: 'blue', country: 'USA', type: 'F-16C_50', count: 2, player: false, start: 'air', role: 'cas' };
const HIND = { side: 'red', country: 'USSR', type: 'Mi-24P', count: 1, player: true };

async function scene() {
  const small = await smallStore({ terrain }),
    { store, does } = small;
  const tanks = (y, more) => does('add_group', { ...TANKS, pos: at(1000, y), ...more }).groupId;
  const viper = (y, more) =>
    does('add_flight', { ...VIPER, pos: at(60000, y), route: [{ pos: at(20000, y) }, { pos: at(9000, y) }], ...more }).groupId;
  const give = (from, to, ...sections) => does('copy_settings', { fromGroupId: from, toGroupIds: [to].flat(), sections });
  const see = (id) => groupById(store.state, id);
  return { ...small, tanks, viper, give, see };
}

test('a group of the file whose crews have no level has none to give, and the rest goes', async () => {
  const { store, tanks, viper, see } = await scene();
  const [bare, other] = [tanks(2000, { orders: { alarm: 2 } }), tanks(4000)],
    pilots = viper(3000);
  const { root } = store.state.docs.mission,
    { path } = indexOf(root).groups.get(bare);
  const without = [1, 2].reduce((t, i) => removeIn(t, [...path, 'units', i, 'skill']), root);
  const opened = createStore(withRoot(store.state, 'mission', without), { terrain, tables }),
    from = groupById(opened.state, bare);
  assert.equal(from.units[0].skill, null);
  assert.deepEqual([sectionsOf(from).includes('skill'), canTake('skill', from, see(other))], [false, false]);
  const { ok, copied, skipped } = opened.run('copy_settings', {
    fromGroupId: bare,
    toGroupIds: [other, pilots],
    sections: ['orders', 'skill'],
  });
  assert.deepEqual([ok, copied], [true, { orders: [other, pilots], skill: [] }]);
  assert.deepEqual(
    skipped.map(({ groupId, section }) => [groupId, section]),
    [
      [other, 'skill'],
      [pilots, 'skill'],
    ],
  );
  assert.equal(groupById(opened.state, other).orders.alarm, 2);
});

test('the route of another takes the place of the former one, and the tasks that go away with it are said', async () => {
  const { does, store, tanks, viper, give } = await scene();
  const [from, to] = [viper(3000), viper(9000)];
  does('add_task', { groupId: to, index: 1, task: 'attackGroup', params: { targetId: tanks(2000) } });
  const { warnings, removedTasks, copied } = give(from, to, 'route');
  assert.deepEqual([copied.route, removedTasks], [[to], [{ groupId: to, tasks: ['AttackGroup'] }]]);
  assert.deepEqual(warnings, [{ code: 'TASKS_WENT_WITH_ROUTE', params: { n: 1 }, refs: [{ kind: 'group', id: to }] }]);
  assert.deepEqual(tasksAt(store.state, to, 1), []);
  assert.deepEqual(give(from, to, 'route').warnings, []);
});

test('a flight has no rules of engagement to give to a site, nor a ship a dispersal', async () => {
  const { does, tanks, viper, give, see } = await scene();
  const site = tanks(2000, { orders: { roe: 4, alarm: 2, dispersalS: 300 } }),
    flight = viper(3000);
  does('set_group', { groupId: flight, orders: { invisible: true } });
  give(flight, site, 'orders');
  const { roe, alarm, dispersalS, invisible } = see(site).orders;
  assert.deepEqual({ roe, alarm, dispersalS, invisible }, { roe: 4, alarm: 2, dispersalS: 300, invisible: true });
  give(10, site, 'orders');
  assert.equal(see(10).category, 'ship');
  assert.equal(see(site).orders.dispersalS, 300);
});

test('that a group appears later is not given, nor copied with it when a sentence makes it wait', async () => {
  const { does, tanks, give, see } = await scene();
  const [called, other] = [tanks(2000), tanks(5000)];
  does('add_trigger', { recipe: 'reinforceAtTime', values: { afterS: 600, spawnId: called, side: 'blue' } });
  assert.equal(see(called).lateActivation, true);
  give(called, other, 'orders');
  const [copy] = does('duplicate_objects', { refs: [{ kind: 'group', id: called }], to: at(1000, 20000) }).created;
  assert.deepEqual([see(other).lateActivation, see(copy.id).lateActivation], [false, false]);
  // one that the user made late himself is a model for his scripts: its copy is late too
  does('set_group', { groupId: other, lateActivation: true });
  const [again] = does('duplicate_objects', { refs: [{ kind: 'group', id: other }], to: at(1000, 30000) }).created;
  assert.equal(see(again.id).lateActivation, true);
});

test('the channels of a player go to players alone, and those without players keep the frequency', async () => {
  const { store, does, viper, give, see } = await scene();
  const ai = viper(3000),
    [mixed, other] = [viper(6000, { player: true }), viper(9000, { player: true })];
  does('set_unit', { unitId: see(mixed).units[1].id, skill: 'High' });
  does('set_radio', { unitIds: [see(mixed).units[0].id], radio: 1, channels: [{ channel: 1, mhz: 251.5 }] });
  does('set_group', { groupId: mixed, frequencyMhz: 260 });
  const radios = (id) =>
    list(get(indexOf(store.state.docs.mission.root).groups.get(id).table, 'units')).map((unit) => get(unit, 'Radio', 1, 'channels', 1));
  assert.equal(canTake('radio', see(ai), see(mixed)), false);
  assert.deepEqual(radios(mixed), [251.5, undefined]);
  give(mixed, [ai, other], 'radio');
  assert.deepEqual(
    [radios(ai), radios(other)],
    [
      [undefined, undefined],
      [251.5, 251.5],
    ],
  );
  assert.deepEqual([see(ai).frequencyMhz, see(other).frequencyMhz], [260, 260]);
});

test('a route that ends on a pad is given with its pad', async () => {
  const { does, give, see } = await scene();
  const { unitId: padId } = does('add_farp', { side: 'red', country: 'USSR', pos: at(30000, 2000), kind: 'farp', evenIfEnemyNear: true });
  const route = [{ pos: at(10000, 2000) }, { pos: at(30000, 2000), type: 'landRefuelRearm', padId }];
  const { groupId: from } = does('add_flight', { ...HIND, start: 'parkingCold', padId, route }),
    { groupId: to } = does('add_flight', { ...HIND, start: 'air', pos: at(40000, 9000), route: [{ pos: at(0, 0) }] });
  assert.deepEqual(give(from, to, 'route').copied.route, [to]);
  const last = see(to).route.at(-1);
  assert.deepEqual([last.type, last.padUnitId, last.x], ['landRefuelRearm', padId, 30000]);
});

test('a group that is locked takes the settings, but neither the route nor the formation', async () => {
  const { does, tanks, give, see } = await scene();
  const [from, to] = [tanks(2000, { orders: { alarm: 2 } }), tanks(5000)];
  does('add_waypoint', { groupId: from, point: { pos: at(3000, 500) } });
  does('lock_groups', { groupIds: [to], locked: true });
  const { copied, skipped } = give(from, to, 'orders', 'route');
  assert.deepEqual([copied, skipped], [{ orders: [to], route: [] }, [{ groupId: to, section: 'route', code: 'LOCKED' }]]);
  assert.deepEqual([see(to).orders.alarm, see(to).route.length], [2, 1]);
});
