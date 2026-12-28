import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get, list } from '../../../src/core/lua.js';
import { groupById } from '../../../src/core/views.js';
import { indexOf } from '../../../src/core/walk.js';
import { changedLines, handMadeTerrain, smallStore, textsOf } from './helpers.js';

const hours = (state, id) => groupById(state, id).route.map((p) => Math.round(p.etaS));
const pointsOf = (state, id) => list(get(indexOf(state.docs.mission.root).groups.get(id).table, 'route', 'points'));

const spanOf = (state, id) => get(indexOf(state.docs.mission.root).groups.get(id).table, 'route', 'spans', 1);

/** The lines of the mission that an operation changes. */
async function linesChanged(op, input, terrain = null) {
  const { store, does } = await smallStore({ terrain }),
    before = textsOf(store.state).mission;
  does(op, input);
  return { state: store.state, ...changedLines(before, textsOf(store.state).mission) };
}

test('naming a point changes its name and nothing else, wherever the points are', async () => {
  const { gone, come } = await linesChanged('set_waypoint', { groupId: 3, index: 2, name: 'Ford' });
  assert.deepEqual([gone, come], [[], ['["name"] = "Ford",']]);
  const start = await linesChanged('set_waypoint', { groupId: 13, index: 0, name: 'Push' });
  assert.deepEqual([start.gone, start.come], [[], ['["name"] = "Push",']]);
  // a file may have points where we would not put one: its owner can still name them
  const everywhereWater = { ...handMadeTerrain(), ground: () => 'water', slopeDeg: () => 90 };
  assert.deepEqual((await linesChanged('set_waypoint', { groupId: 3, index: 2, name: 'End' }, everywhereWater)).come, [
    '["name"] = "End",',
  ]);
});

test('a point whose name is a key of the dictionary keeps its key', async () => {
  const { store, does } = await smallStore(),
    before = textsOf(store.state);
  assert.equal(does('set_waypoint', { groupId: 3, index: 1, name: 'Ford' }).route[1].name, 'Ford');
  const after = textsOf(store.state);
  assert.equal(after.mission, before.mission);
  assert.deepEqual(changedLines(before.dictionary, after.dictionary), {
    gone: ['["DictKey_WptName_9"] = "Bridge",'],
    come: ['["DictKey_WptName_9"] = "Ford",'],
  });
  assert.deepEqual(groupById(store.state, 3).meta, { touched: true });
});

test('another speed moves the hours from there on, by the time that DCS counted, and keeps the paths', async () => {
  const { state, gone, come } = await linesChanged('set_waypoint', { groupId: 3, index: 1, speedKmh: 80 }, handMadeTerrain());
  assert.deepEqual(hours(state, 3), [0, 270, 630]);
  assert.deepEqual(gone.map((line) => line.split(' ')[0]).sort(), ['["ETA"]', '["ETA"]', '["speed"]']);
  assert.equal(come.length, 3);
  assert.notEqual(spanOf(state, 3), undefined);
  const last = await linesChanged('set_waypoint', { groupId: 3, index: 2, speedKmh: 20 });
  assert.deepEqual(hours(last.state, 3), [0, 540, 1260]);
  const locked = await linesChanged('set_waypoint', { groupId: 3, index: 2, etaS: 1260 });
  assert.deepEqual([hours(locked.state, 3), Math.round(groupById(locked.state, 3).route[2].speedKmh)], [[0, 540, 1260], 20]);
});

test('another formation is another way: the paths and the hour of the leg are made again', async () => {
  const { state } = await linesChanged('set_waypoint', { groupId: 3, index: 2, formation: 'On Road' });
  assert.equal(spanOf(state, 3), undefined);
  assert.deepEqual(hours(state, 3), [0, 540, 900]);
});

test('a point that moves changes the two legs beside it: hours follow, speeds stay', async () => {
  const { store, does } = await smallStore();
  does('move_waypoint', { groupId: 3, index: 1, to: { x: -10000, y: 54000 } });
  assert.deepEqual(hours(store.state, 3), [0, 360, 900]);
  assert.deepEqual(
    groupById(store.state, 3).route.map((p) => Math.round(p.speedKmh)),
    [0, 40, 40],
  );
  assert.equal(spanOf(store.state, 3), undefined, 'DCS makes the paths again');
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
  does('add_waypoint', { groupId: 12, point: { pos: { x: 90000, y: -50000 } } });
  assert.deepEqual(does('delete_waypoint', { groupId: 12, index: 1 }).removedTasks, ['Orbit']);
  assert.equal(groupById(store.state, 12).route.length, 2);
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
  for (const groupId of [12, 13]) does('add_waypoint', { groupId, point: { pos: { x: 90000, y: -50000 } } });
  assert.deepEqual(
    does('delete_waypoint', { groupId: 12, index: 1 }).warnings.map((w) => w.code),
    ['WAYPOINT_NAMED_BY_TASK'],
  );
  assert.deepEqual(does('delete_waypoint', { groupId: 13, index: 1 }).warnings, []);
});

test('a point that lands is on an airfield that exists, with or without a terrain', async () => {
  const { store, does, refuses } = await smallStore();
  assert.deepEqual(refuses('set_waypoint', { groupId: 13, index: 1, airbaseId: 9999 }, 'NOT_FOUND'), { kind: 'airbase', id: 9999 });
  assert.equal(refuses('set_waypoint', { groupId: 13, index: 1, type: 'land' }, 'NEED_AIRBASE').type, 'land');
  does('set_waypoint', { groupId: 13, index: 1, type: 'land', airbaseId: 16 });
  // one that has its airfield already can be asked to land again, or to take fuel there
  does('set_waypoint', { groupId: 13, index: 1, type: 'landRefuelRearm' });
  assert.equal(groupById(store.state, 13).route[1].airbaseId, 16);
});

test('a point that lands no more flies at the height of the one before it', async () => {
  const { store, does } = await smallStore({ terrain: handMadeTerrain() });
  does('set_waypoint', { groupId: 11, index: 2, type: 'turningPoint' });
  const { altM, altRef, airbaseId, type } = groupById(store.state, 11).route[2];
  assert.deepEqual([altM, altRef, airbaseId, type], [6000, 'MSL', null, 'turningPoint']);
  does('add_waypoint', { groupId: 13, point: { pos: { x: 9000, y: 74000 }, type: 'land', airbaseId: 14 } });
  does('set_waypoint', { groupId: 13, index: 2, type: 'flyOver', altM: 200, altRef: 'AGL' });
  assert.deepEqual([groupById(store.state, 13).route[2].altM, groupById(store.state, 13).route[2].altRef], [200, 'AGL']);
});

test('nothing on wheels goes at the speed of a jet', async () => {
  const { refuses } = await smallStore();
  assert.deepEqual(refuses('set_waypoint', { groupId: 3, index: 1, speedKmh: 3000 }, 'BAD_VALUE'), { field: 'speedKmh', maximum: 120 });
  refuses('add_waypoint', { groupId: 14, point: { pos: { x: 0, y: 0 }, speedKmh: 900 } }, 'BAD_VALUE');
});

test('a group that crosses water already can lose a unit, but not be sent across water again', async () => {
  const dry = handMadeTerrain(),
    { store, does, refuses } = await smallStore({ terrain: dry });
  const { groupId, unitIds } = does('add_group', {
    side: 'red',
    country: 'USSR',
    pos: { x: -22000, y: 64000 },
    units: [{ type: 'T-55', count: 2 }],
    route: [{ pos: { x: -22000, y: 70000 } }],
  });
  store.setTerrain({ ...dry, ground: (p) => (p.y > 66000 && p.y < 67000 ? 'water' : dry.ground(p)) });
  does('delete_objects', { refs: [{ kind: 'unit', id: unitIds[0] }] });
  assert.equal(refuses('add_waypoint', { groupId, point: { pos: { x: -22000, y: 60000 } } }, 'BAD_GROUND').why, 'water');
});

test('a flight that has its hour and its speed waits before it goes: the wait is in no speed, whatever moves then', async () => {
  const { store, does, refuses } = await smallStore({ terrain: handMadeTerrain() });
  const hind = { side: 'red', country: 'USSR', type: 'Mi-24P', count: 2, player: true, start: 'parkingCold', airbaseId: 14 };
  const { groupId } = does('add_flight', {
    ...hind,
    route: [
      { pos: { x: 20000, y: 60000 }, etaS: 3000, speedKmh: 180 },
      { pos: { x: 30000, y: 30000 }, speedKmh: 180 },
    ],
  });
  const paces = () => groupById(store.state, groupId).route.map((p) => Math.round(p.speedKmh));
  const legS = () => hours(store.state, groupId)[2] - hours(store.state, groupId)[1];
  assert.deepEqual([paces().slice(1), hours(store.state, groupId)[1]], [[180, 180], 3000]);
  does('set_waypoint', { groupId, index: 1, etaS: 3600 });
  assert.deepEqual([paces().slice(1), hours(store.state, groupId)[1]], [[180, 180], 3600], 'later, it waits longer');
  const before = legS();
  does('move_waypoint', { groupId, index: 1, to: { x: 21000, y: 58000 } });
  assert.deepEqual([paces().slice(1), hours(store.state, groupId)[1]], [[180, 180], 3600]);
  assert.ok(legS() < before);
  // without the hour it leaves at once; sooner than that, it flies faster
  does('set_waypoint', { groupId, index: 1, speedKmh: 180 });
  const [, soonest] = hours(store.state, groupId);
  assert.ok(soonest < 3000);
  does('set_waypoint', { groupId, index: 1, etaS: Math.round(soonest * 0.8) });
  assert.ok(Math.abs(paces()[1] - 225) < 2);
  refuses('set_waypoint', { groupId, index: 1, etaS: 3000, speedKmh: 1 }, 'SPEED_AND_TIME');
});
