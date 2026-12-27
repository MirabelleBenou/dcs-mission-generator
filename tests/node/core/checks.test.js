import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../../src/core/checks.js';
import { get, setIn } from '../../../src/core/lua.js';
import { withRoot } from '../../../src/core/state.js';
import { handMadeTerrain, missionFiles, smallStore, tables } from './helpers.js';

const terrain = handMadeTerrain();
const wrong = (state, land = terrain, t = tables) =>
  check(state, { terrain: land, tables: t })
    .filter((c) => !c.ok)
    .map((c) => c.code);
const at = (x, y) => ({ x, y });
const TANKS = { side: 'red', country: 'USSR', pos: at(0, 0), units: [{ type: 'T-55', count: 3 }] };

test('a mission that was opened is not judged on what nobody touched', async () => {
  const { mission } = missionFiles(),
    twice = mission.replace('["unitId"] = 42', '["unitId"] = 41').replace('"T-55"', '"T-1000"');
  const { store, does } = await smallStore({ changes: { mission: twice } });
  assert.deepEqual(wrong(store.state), []);
  assert.deepEqual(wrong(store.state, null), []);
  does('set_group', { groupId: 5, hiddenOnMap: true });
  assert.deepEqual(wrong(store.state), ['UNKNOWN_TYPE']);
  does('set_group', { groupId: 4, hiddenOnMap: true });
  assert.deepEqual(wrong(store.state), ['TWO_WITH_ONE_ID', 'UNKNOWN_TYPE']);
});

test('without a terrain, the checks say that nobody looked at the ground', async () => {
  const { store, does } = await smallStore();
  does('add_group', { ...TANKS, pos: at(-12000, 52500) });
  assert.deepEqual(wrong(store.state, null), ['GROUND_NOT_LOOKED_AT']);
  assert.deepEqual(wrong(store.state), ['BAD_GROUND']);
});

test('a route in the water, a road that is not there, an airfield that would change hands', async () => {
  const { store, does } = await smallStore();
  does('add_group', { ...TANKS, pos: at(-12000, 50000), route: [{ pos: at(-12000, 55000) }] });
  assert.deepEqual(wrong(store.state), ['WATER_ON_ROUTE']);
  store.undo();
  does('add_group', { ...TANKS, route: [{ pos: at(9000, 0), formation: 'On Road' }] });
  assert.deepEqual(wrong(store.state), ['NO_ROAD_PATH']);
  store.undo();
  does('add_group', { ...TANKS, pos: at(219000, -33000) });
  assert.deepEqual(wrong(store.state), ['NEAR_AIRFIELD']);
});

test('two things in one place, and more units than a server likes', async () => {
  const { store, does } = await smallStore();
  does('add_static', { side: 'red', country: 'USSR', type: 'Warehouse', pos: at(-24001, 62001) });
  const [same] = check(store.state, { terrain, tables }).filter((c) => !c.ok);
  assert.deepEqual([same.code, same.refs.length, same.severity], ['SAME_PLACE', 2, 'warning']);
  store.undo();
  for (const x of [10000, 20000]) does('add_group', { ...TANKS, pos: at(x, 0), units: [{ type: 'T-55', count: 70 }] });
  assert.deepEqual(wrong(store.state), ['MANY_UNITS']);
});

test('what still names a thing that we took away is said, and what was already broken is not', async () => {
  const broken = missionFiles().mission.replace('["zone"] = 1,', '["zone"] = 77,');
  const { store, does } = await smallStore({ changes: { mission: broken } });
  assert.deepEqual(wrong(store.state), []);
  does('delete_objects', { refs: [{ kind: 'group', id: 5 }], evenIfReferenced: true });
  const [found] = check(store.state, { terrain, tables }).filter((c) => !c.ok);
  assert.equal(found.code, 'NAMED_BUT_GONE');
  assert.deepEqual(
    found.params.found.map((f) => [f.kind, f.id, f.by.kind]),
    [
      ['unit', 51, 'group'],
      ['group', 5, 'trigger'],
    ],
  );
});

test('two flights on one stand, a base of the other side, a country without a side: DCS would spoil the mission', async () => {
  const { store, does } = await smallStore({ terrain });
  does('set_group', { groupId: 11, uncontrolled: true });
  const units = ['coalition', 'blue', 'country', 1, 'plane', 'group', 1, 'units'],
    root = () => store.state.docs.mission.root;
  const edited = (path, value) => withRoot(store.state, 'mission', setIn(root(), path, value));
  assert.deepEqual(wrong(edited([...units, 2, 'parking_id'], get(root(), ...units, 1, 'parking_id'))), ['STAND_SHARED']);
  assert.deepEqual(wrong(edited(['coalitions', 'blue'], { 1: 80 })), ['COUNTRY_WITHOUT_SIDE']);
  assert.deepEqual(wrong(edited(['coalition', 'blue', 'country', 1, 'plane', 'group', 1, 'route', 'points', 1, 'ETA_locked'], false)), [
    'ROUTE_WITHOUT_HOURS',
  ]);
  const { warehouses } = store.state.docs;
  assert.deepEqual(wrong(withRoot(store.state, 'warehouses', setIn(warehouses.root, ['airports', 16, 'coalition'], 'RED'))), [
    'AIRBASE_NOT_FRIENDLY',
  ]);
});

test('a type that was not in service yet is said, when the years are known', async () => {
  const { store, does } = await smallStore();
  does('add_group', TANKS);
  assert.deepEqual(wrong(store.state, terrain, { ...tables, serviceYears: { vehicles: { 'T-55': [1958, 1958, null] } } }), []);
  does('set_date_time', { date: '1950-01-01' });
  assert.deepEqual(wrong(store.state, terrain, { ...tables, serviceYears: { vehicles: { 'T-55': [1958, 1958, null] } } }), ['TOO_RECENT']);
});

test('check_mission gives what the checks found, or only what they found about some things', async () => {
  const { does } = await smallStore({ terrain });
  const { groupId } = does('add_group', { ...TANKS, route: [{ pos: at(9000, 0), formation: 'On Road' }] });
  assert.deepEqual(
    does('check_mission', {}).findings.map((f) => f.code),
    ['NO_ROAD_PATH'],
  );
  assert.equal(does('check_mission', { refs: [{ kind: 'group', id: groupId }] }).findings.length, 1);
  assert.equal(does('check_mission', { refs: [{ kind: 'group', id: 3 }] }).findings.length, 0);
});
