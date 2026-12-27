import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../../src/core/checks.js';
import { assign, get, removeIn, setIn } from '../../../src/core/lua.js';
import { withRoot } from '../../../src/core/state.js';
import { groupById } from '../../../src/core/views.js';
import { indexOf } from '../../../src/core/walk.js';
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
  const [first, second] = [1, 2].map((i) => get(root(), ...units, i));
  assert.deepEqual(wrong(edited([...units, 2], assign(second, { x: get(first, 'x'), y: get(first, 'y') }))), ['STAND_SHARED']);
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

// ---------------------------------------------------------------- the flights

const FLIGHT = {
  side: 'blue',
  country: 'USA',
  type: 'F-5E-3',
  count: 1,
  player: true,
  start: 'air',
  pos: at(0, 0),
  route: [{ pos: at(9000, 0) }],
};
const { pos, route, ...anywhere } = FLIGHT;
const PARKED = { ...anywhere, start: 'parkingCold', airbaseId: 16, stands: ['12'] };
const tableOf = (state, id) => indexOf(state.docs.mission.root).groups.get(id);

/** The state with something changed in a group, as another program could have. */
function edited(state, id, path, value) {
  return withRoot(state, 'mission', setIn(state.docs.mission.root, [...tableOf(state, id).path, ...path], value));
}

test('what cannot be put is found when it is there: a seat for nobody, a stand too small, a radio that has no such frequency', async () => {
  const { store, does } = await smallStore({ terrain });
  const { groupId } = does('add_flight', PARKED);
  assert.deepEqual(wrong(store.state), []);
  const bomber = edited(store.state, groupId, ['units', 1, 'type'], 'B-52H');
  assert.deepEqual(wrong(bomber), ['WRONG_STAND', 'NOT_FLYABLE']);
  assert.deepEqual(wrong(bomber, null).includes('WRONG_STAND'), false);
  assert.deepEqual(wrong(edited(store.state, groupId, ['units', 1, 'type'], 'Some-Mod')), ['UNKNOWN_TYPE']);
  const [radio] = check(edited(store.state, groupId, ['frequency'], 30), { terrain, tables }).filter((c) => !c.ok);
  assert.deepEqual([radio.code, radio.severity, radio.params.found], ['BAD_FREQUENCY', 'blocking', [{ frequencyMhz: 30, type: 'F-5E-3' }]]);
});

test('a static aircraft on the stand of a player is found, whichever came first; one on a pad is where it should be', async () => {
  const { store, does } = await smallStore({ terrain });
  const { groupId } = does('add_flight', PARKED),
    [{ x, y }] = groupById(store.state, groupId).units;
  does('add_static', { side: 'blue', country: 'USA', type: 'F-16C_50', pos: at(x + 3, y) });
  assert.deepEqual(wrong(store.state), ['STAND_SHARED']);
  store.undo();
  does('add_static', { side: 'red', country: 'USSR', type: 'Invisible FARP', pos: at(50000, 0) });
  does('add_static', { side: 'red', country: 'USSR', type: 'Mi-24P', pos: at(50000, 0) });
  assert.deepEqual(wrong(store.state), []);
  does('add_static', { side: 'red', country: 'USSR', type: 'Warehouse', pos: at(50001, 0) });
  assert.deepEqual(wrong(store.state), ['SAME_PLACE']);
});

test('a landing without an airfield and a callsign that two flights have are said', async () => {
  const { store, does } = await smallStore({ terrain });
  const [a, b] = [0, 1].map(() =>
    does('add_flight', { ...FLIGHT, route: [{ pos: at(9000, 0) }, { pos: at(0, 0), type: 'land', airbaseId: 16 }] }),
  );
  assert.deepEqual(wrong(store.state), []);
  const points = get(tableOf(store.state, a.groupId).table, 'route', 'points');
  assert.deepEqual(wrong(edited(store.state, a.groupId, ['route', 'points', 3], removeIn(get(points, 3), ['airdromeId']))), [
    'LANDS_NOWHERE',
  ]);
  const { callsign } = groupById(store.state, a.groupId).units[0];
  does('set_unit', { unitId: b.unitIds[0], callsign });
  const [twice] = check(store.state, { terrain, tables }).filter((c) => !c.ok);
  assert.deepEqual(
    [twice.code, twice.severity, twice.params.found, twice.refs.map((r) => r.id)],
    ['CALLSIGN_TWICE', 'warning', [{ callsign }], [a.groupId, b.groupId]],
  );
});

test('DCS wants a fixed hour or a fixed speed at each point, and does not care whether the hours go up', async () => {
  const { store, does } = await smallStore({ terrain });
  const { groupId } = does('add_flight', FLIGHT),
    second = ['route', 'points', 2];
  assert.deepEqual(wrong(edited(store.state, groupId, [...second, 'ETA'], -50)), []);
  assert.deepEqual(wrong(edited(store.state, groupId, [...second, 'speed_locked'], false)), ['ROUTE_WITHOUT_HOURS']);
});

test('the checks say what the triggers and the scripts have to say', async () => {
  const { store, does } = await smallStore({ terrain });
  does('add_file', { name: 'a.lua', text: 'os.exit()' });
  assert.deepEqual(wrong(store.state), ['SCRIPT_TO_SEE']);
});

test('a flight that has nothing to attack is found, and one that is told what DCS would take away', async () => {
  const { store, does } = await smallStore();
  const found = (code) => check(store.state, { terrain: null, tables }).find((one) => one.code === code);
  const away = { side: 'blue', country: 'USA', type: 'F-16C_50', count: 1, player: false, start: 'air', pos: { x: 0, y: 0 } };
  const { groupId } = does('add_flight', { ...away, role: 'intercept', route: [{ pos: { x: 0, y: 50000 } }] });
  assert.deepEqual(found('WITHOUT_TARGET').refs, [{ kind: 'group', id: groupId }]);
  does('add_task', { groupId, index: 1, task: 'attackGroup', params: { targetId: 14 } });
  assert.ok(found('WITHOUT_TARGET').ok && found('TASK_OUT_OF_PLACE').ok);
  // with another task, DCS would take the attack away without a word
  does('set_task', { groupId, task: 'CAP' });
  assert.deepEqual(found('TASK_OUT_OF_PLACE').params.found, [{ index: 1, task: 'attackGroup', has: 'CAP' }]);
  assert.equal(found('TASK_OUT_OF_PLACE').severity, 'warning');
});

test('missiles that reach far, and nobody among the players who can hunt their radar', async () => {
  const { store, does } = await smallStore();
  const found = () => check(store.state, { terrain: null, tables }).find(({ code }) => code === 'NOBODY_FOR_RADARS');
  does('add_group', {
    side: 'red',
    country: 'USSR',
    pos: { x: 5000, y: 5000 },
    units: [{ type: 'Kub 1S91 str' }, { type: 'Kub 2P25 ln' }],
  });
  assert.ok(found().ok, 'an F-16 can');
  for (const unitId of [111, 112]) does('set_unit', { unitId, skill: 'High' });
  assert.ok(found().ok, 'and without a player there is no question');
  const eagle = { side: 'blue', country: 'USA', type: 'F-15C', count: 1, player: true, start: 'air', pos: { x: 0, y: 0 } };
  does('add_flight', { ...eagle, route: [{ pos: { x: 0, y: 50000 } }] });
  assert.equal(found().refs.length, 1);
  does('add_flight', { ...eagle, type: 'UH-1H', route: [{ pos: { x: 0, y: 5000 } }] });
  assert.ok(found().ok, 'helicopters come under it');
});
