import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get, list } from '../../../src/core/lua.js';
import { groupById } from '../../../src/core/views.js';
import { indexOf } from '../../../src/core/walk.js';
import { handMadeTerrain, smallStore } from './helpers.js';

const hours = (state, id) => groupById(state, id).route.map((p) => Math.round(p.etaS));
const pointsOf = (state, id) => list(get(indexOf(state.docs.mission.root).groups.get(id).table, 'route', 'points'));

test('a point that moves changes the two legs beside it: hours follow, speeds stay', async () => {
  const { store, does } = await smallStore();
  does('move_waypoint', { groupId: 3, index: 1, to: { x: -10000, y: 54000 } });
  assert.deepEqual(hours(store.state, 3), [0, 360, 900]);
  assert.deepEqual(
    groupById(store.state, 3).route.map((p) => Math.round(p.speedKmh)),
    [0, 40, 40],
  );
  assert.equal(
    get(indexOf(store.state.docs.mission.root).groups.get(3).table, 'route', 'spans', 1),
    undefined,
    'DCS makes the paths again',
  );
});

test('an hour that is fixed stays, and the speed follows from it', async () => {
  const { store, does } = await smallStore();
  does('set_waypoint', { groupId: 3, index: 1, etaS: 1080 });
  const { route } = groupById(store.state, 3);
  assert.deepEqual([route[1].etaS, Math.round(route[1].speedKmh), route[1].timeLocked, Math.round(route[2].etaS)], [1080, 20, true, 1440]);
  does('move_waypoint', { groupId: 3, index: 1, to: { x: -10000, y: 53000 } });
  assert.deepEqual([groupById(store.state, 3).route[1].etaS, Math.round(groupById(store.state, 3).route[1].speedKmh)], [1080, 10]);
  does('set_waypoint', { groupId: 3, index: 1, speedKmh: 40 });
  assert.deepEqual(
    groupById(store.state, 3).route.map((p) => p.timeLocked),
    [true, false, false],
  );
  for (const [i, point] of pointsOf(store.state, 3).entries())
    assert.notEqual(i > 0 && get(point, 'ETA_locked'), get(point, 'speed_locked'));
});

test('a new point goes where it is asked, and does as the one before it', async () => {
  const { store, does } = await smallStore();
  assert.equal(does('add_waypoint', { groupId: 3, point: { pos: { x: -10000, y: 53000 } }, afterIndex: 0 }).index, 1);
  assert.equal(does('add_waypoint', { groupId: 3, point: { pos: { x: -10000, y: 70000 }, formation: 'Cone' } }).index, 4);
  assert.deepEqual(
    groupById(store.state, 3).route.map((p) => p.formation),
    ['On Road', 'On Road', 'On Road', 'Off Road', 'Cone'],
  );
  does('add_waypoint', { groupId: 12, point: { pos: { x: 200000, y: -50000 } } });
  const last = groupById(store.state, 12).route[2];
  assert.deepEqual([last.altM, last.altRef, last.speedKmh], [6000, 'MSL', 720]);
});

test('a point goes away with its tasks, which are named', async () => {
  const { store, does } = await smallStore();
  assert.deepEqual(does('delete_waypoint', { groupId: 12, index: 1 }).removedTasks, ['Orbit']);
  assert.equal(groupById(store.state, 12).route.length, 1);
  assert.deepEqual(does('set_route', { groupId: 12, points: [{ pos: { x: 0, y: 0 } }] }).removedTasks, []);
});

test('the start moves with the whole group, which then faces the next point', async () => {
  const { store, does } = await smallStore();
  does('move_waypoint', { groupId: 3, index: 0, to: { x: -10000, y: 62000 } });
  const view = groupById(store.state, 3);
  assert.deepEqual([view.y, view.units[2].y, view.route[1].y, view.headingDeg], [62000, 61940, 56000, 270]);
});

test('the start of a flight in the air gives its height and speed to the aircraft', async () => {
  const { store, does } = await smallStore();
  does('set_waypoint', { groupId: 13, index: 0, altM: 500, altRef: 'AGL', speedKmh: 360 });
  const { table } = indexOf(store.state.docs.mission.root).groups.get(13);
  assert.deepEqual(
    ['alt', 'alt_type', 'speed'].map((k) => get(table, 'units', 1, k)),
    [500, 'RADIO', 100],
  );
  assert.equal(groupById(store.state, 13).route[0].timeLocked, true);
});

test('a flight lands where it is told, and a point that no longer lands leaves the airfield', async () => {
  const { store, does } = await smallStore({ terrain: handMadeTerrain() });
  does('set_waypoint', { groupId: 13, index: 1, type: 'land', airbaseId: 16 });
  const { route } = groupById(store.state, 13);
  assert.deepEqual([route[1].type, route[1].airbaseId, route[1].x], ['land', 16, 221470]);
  does('set_waypoint', { groupId: 13, index: 1, type: 'flyOver' });
  assert.deepEqual([groupById(store.state, 13).route[1].type, groupById(store.state, 13).route[1].airbaseId], ['flyOver', null]);
});

test('a group follows the roads between two points that are both on them', async () => {
  const { store, does } = await smallStore({ terrain: handMadeTerrain() });
  assert.deepEqual(
    does('set_road_mode', { groupId: 3, follow: true }).roadLegs.map((leg) => leg.kind),
    ['road', 'road'],
  );
  assert.deepEqual(
    does('set_road_mode', { groupId: 3, follow: false, fromIndex: 1, toIndex: 1 }).roadLegs.map((leg) => leg.kind),
    ['offRoad', 'offRoad'],
  );
  assert.equal(groupById(store.state, 3).followsRoads, false);
  const { route, warnings } = does('move_waypoint', { groupId: 3, index: 1, to: { x: -9000, y: 57000 }, snapToRoad: true });
  assert.deepEqual([route[1].x, route[1].formation, warnings], [-10000, 'On Road', []]);
});

test('a column that would find no road is said, for DCS says nothing', async () => {
  const { does } = await smallStore({ terrain: handMadeTerrain() });
  const { warnings, roadLegs } = does('set_route', { groupId: 5, points: [{ pos: { x: -22000, y: 90000 } }], followRoads: true });
  assert.deepEqual(
    roadLegs.map((leg) => leg.kind),
    ['unknown'],
  );
  assert.deepEqual([...new Set(warnings.map((w) => w.code))], ['NO_ROAD_PATH', 'FAR_FROM_ROAD']);
});

test('a task that counts the points gets a word when their numbers change', async () => {
  const { does } = await smallStore({
    changes: {
      mission: (await import('./helpers.js'))
        .missionFiles()
        .mission.replace('["pattern"] = "Circle",', '["pattern"] = "Circle",\n["goToWaypointIndex"] = 1,'),
    },
  });
  assert.deepEqual(
    does('delete_waypoint', { groupId: 12, index: 1 }).warnings.map((w) => w.code),
    ['WAYPOINT_NAMED_BY_TASK'],
  );
  assert.deepEqual(does('delete_waypoint', { groupId: 13, index: 1 }).warnings, []);
});
