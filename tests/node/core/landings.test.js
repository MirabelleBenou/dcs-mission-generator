/** The points of a route that come down on a pad, and the hours at which a flight starts and passes. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get, toJS } from '../../../src/core/lua.js';
import { groupById, tasksAt } from '../../../src/core/views.js';
import { indexOf } from '../../../src/core/walk.js';
import { changedLines, handMadeTerrain, smallStore, textsOf, undoesAll } from './helpers.js';

const at = (x, y) => ({ x, y });
const terrain = handMadeTerrain();
const table = (state, id) => indexOf(state.docs.mission.root).groups.get(id).table;
const pointOf = (state, id, index) => toJS(get(table(state, id), 'route', 'points', index + 1));
const HIP = { side: 'red', country: 'USSR', type: 'Mi-8MT', count: 1, player: true, start: 'parkingCold', airbaseId: 14 };
const VIPER = { side: 'blue', country: 'USA', type: 'F-16C_50', count: 2, player: false, start: 'parkingCold', airbaseId: 16 };
const PAD = { side: 'red', country: 'USSR', pos: at(1000, 60000), kind: 'singlePad', services: false };
const OUT = { pos: at(20000, 60000), altM: 50 };

/** A flight that comes down on a pad and takes fuel there. */
async function scene() {
  const small = await smallStore({ terrain });
  const { groupId: padGroup, unitId: padId } = small.does('add_farp', PAD);
  const { groupId } = small.does('add_flight', { ...HIP, route: [OUT, { pos: at(0, 0), type: 'landRefuelRearm', padId }] });
  return { ...small, padGroup, padId, groupId };
}

test('a route ends on a pad and takes fuel there, in the form of the DCS editor', async () => {
  const { store, groupId, padId } = await scene();
  const { type, action, helipadId, linkUnit, timeReFuAr, airdromeId, x, y, alt } = pointOf(store.state, groupId, 2);
  assert.deepEqual(
    { type, action, helipadId, linkUnit, timeReFuAr, airdromeId, x, y, alt },
    {
      type: 'LandingReFuAr',
      action: 'LandingReFuAr',
      helipadId: padId,
      linkUnit: padId,
      timeReFuAr: 10,
      airdromeId: undefined,
      ...PAD.pos,
      alt: 0,
    },
  );
  const { type: named, padUnitId, airbaseId } = groupById(store.state, groupId).route[2];
  assert.deepEqual([named, padUnitId, airbaseId], ['landRefuelRearm', padId, null]);
});

test('from the pad to an airfield, to nothing, and to a pad again: nothing of the former base is left', async () => {
  const { store, does, refuses, groupId, padId } = await scene();
  const set = (changes) => does('set_waypoint', { groupId, index: 2, ...changes }) && pointOf(store.state, groupId, 2);
  const field = set({ type: 'landRefuelRearm', airbaseId: 14 });
  assert.deepEqual([field.airdromeId, field.helipadId, field.linkUnit, field.timeReFuAr, field.x], [14, undefined, undefined, 10, 9000]);
  const pad = set({ type: 'land', padId });
  assert.deepEqual([pad.type, pad.airdromeId, pad.helipadId, pad.timeReFuAr, pad.x], ['Land', undefined, padId, undefined, 1000]);
  refuses('move_waypoint', { groupId, index: 2, to: at(0, 0) }, 'TIED_TO_BASE');
  const free = set({ type: 'turningPoint' });
  assert.deepEqual([free.type, free.helipadId, free.linkUnit, free.alt], ['Turning Point', undefined, undefined, 50]);
  assert.equal(refuses('set_waypoint', { groupId, index: 2, airbaseId: 14, padId }, 'BAD_VALUE').field, 'airbaseId');
  assert.equal(refuses('set_waypoint', { groupId, index: 0, padId }, 'FIRST_POINT').field, 'padId');
});

test('a pad to come down on is a pad, of the side of the flight, and for helicopters', async () => {
  const { does, refuses, groupId } = await scene();
  const { unitId: blue } = does('add_farp', { side: 'blue', country: 'USA', pos: at(60000, 2000), kind: 'invisible', services: false });
  const why = (id, padId) => refuses('add_waypoint', { groupId: id, point: { pos: at(0, 0), padId } }, 'WRONG_PAD').why;
  assert.deepEqual([why(groupId, blue), why(groupId, 61), why(13, blue)], ['side', 'notAPad', 'plane']);
});

test('a pad that moves takes the end of the routes with it, in the same step', async () => {
  const { store, does, groupId, padGroup } = await scene();
  const before = textsOf(store.state),
    [, , last] = groupById(store.state, groupId).route;
  const { changed } = does('move_objects', { refs: [{ kind: 'group', id: padGroup }], to: at(3000, 80000) });
  assert.ok(changed.some(({ id }) => id === groupId));
  const [, , now] = groupById(store.state, groupId).route;
  assert.deepEqual([now.x, now.y, now.padUnitId], [3000, 80000, last.padUnitId]);
  assert.ok(now.etaS > last.etaS + 100, 'the hour follows the way');
  store.undo();
  assert.deepEqual(textsOf(store.state), before);
});

test('the objective takes its attackers along, but not the pad that they come back to', async () => {
  const { store, does, groupId, padId } = await scene();
  const { groupId: target } = does('add_group', { side: 'blue', country: 'USA', pos: at(1100, 60000), units: [{ type: 'M-113' }] });
  does('set_objective', { groupId: target });
  does('set_waypoint', { groupId, index: 1, name: 'x' });
  does('move_objects', { refs: [{ kind: 'group', id: target }], byBearingDeg: 0, byDistanceM: 5000 });
  const { x, y, padUnitId } = groupById(store.state, groupId).route[2];
  assert.deepEqual([x, y, padUnitId], [PAD.pos.x, PAD.pos.y, padId]);
});

// ---------------------------------------------------------------- hours

test('a flight that starts later: the hour is that of its first point, and the others are kept or follow', async () => {
  const { store, does } = await smallStore({ terrain });
  const route = [{ pos: at(150000, 0), etaS: 2400 }, { pos: at(100000, 0) }];
  const { groupId, warnings } = does('add_flight', { ...VIPER, count: 1, startS: 900, route });
  assert.deepEqual(warnings, []);
  const flight = table(store.state, groupId),
    first = pointOf(store.state, groupId, 0);
  assert.deepEqual([get(flight, 'start_time'), first.ETA, first.ETA_locked], [900, 900, true]);
  assert.deepEqual([get(flight, 'uncontrolled'), get(flight, 'lateActivation')], [false, false]);
  const hours = () => groupById(store.state, groupId).route.map(({ etaS, timeLocked }) => [Math.round(etaS), timeLocked]);
  assert.deepEqual(hours(), [
    [900, true],
    [2400, true],
    [2733, false],
  ]);
  does('set_start', { groupId, start: 'parkingHot', startS: 1200 });
  assert.deepEqual([get(table(store.state, groupId), 'start_time'), ...hours().map(([s]) => s)], [1200, 1200, 2400, 2733]);
});

test('without an hour a flight starts with the mission, and only an hour that is asked for changes the file', async () => {
  const { store, does } = await smallStore({ terrain }),
    before = textsOf(store.state);
  does('set_start', { groupId: 11, start: 'parkingCold', startS: 600 });
  assert.equal(get(table(store.state, 11), 'start_time'), 600);
  does('set_start', { groupId: 11, start: 'parkingCold', startS: 0 });
  const { gone, come } = changedLines(before.mission, textsOf(store.state).mission);
  // the hours of the other points come back to a hair's breadth
  assert.ok([...gone, ...come].every((line) => line.startsWith('["ETA"]')) && gone.length === come.length);
  undoesAll(store, before);
});

test('an hour that cannot be kept is refused, a player is told that he will wait, and an activation has its own hour', async () => {
  const { does, refuses } = await smallStore({ terrain });
  const route = [{ pos: at(150000, 0), etaS: 2400 }];
  const { earliestS } = refuses('add_flight', { ...VIPER, count: 1, startS: 2390, route }, 'UNREACHABLE_TIME');
  assert.ok(earliestS > 2390);
  refuses('add_flight', { ...VIPER, count: 1, startS: 60, lateActivation: true }, 'BAD_VALUE');
  const { groupId, warnings } = does('add_flight', { ...HIP, startS: 600 });
  assert.deepEqual(warnings, [{ code: 'PLAYERS_WAIT', params: { startS: 600 }, refs: [{ kind: 'group', id: groupId }] }]);
  assert.deepEqual(
    does('set_start', { groupId: 11, start: 'parkingCold', startS: 300 }).warnings.map(({ code }) => code),
    ['PLAYERS_WAIT'],
  );
});

const standsOf = (state, id) => groupById(state, id).units.map(({ landingStand, landingStandId }) => [landingStandId, landingStand]);

test('a stand at the end of the route: in the form of the DCS editor, kept, and gone with the airfield or the type', async () => {
  const { store, does, refuses } = await smallStore({ terrain });
  does('set_landing_stands', { groupId: 11, stands: ['12', '15'] });
  const first = toJS(get(table(store.state, 11), 'units', 1));
  assert.deepEqual([first.parking_landing, first.parking_landing_id], ['9', '12'], 'the number of the stand, and its name');
  assert.deepEqual(standsOf(store.state, 11), [['9', '12'], ['12', '15']]);
  // what does not touch the end leaves them
  does('move_waypoint', { groupId: 11, index: 1, to: at(15000, 30000) });
  does('set_start', { groupId: 11, start: 'parkingHot' });
  assert.deepEqual(standsOf(store.state, 11), [['9', '12'], ['12', '15']]);
  const { changed } = does('duplicate_objects', { refs: [{ kind: 'group', id: 11 }], to: at(0, 0) });
  const copy = changed.find(({ kind, id }) => kind === 'group' && id !== 11).id;
  assert.deepEqual(standsOf(store.state, copy), [[null, null], [null, null]], 'two flights do not park on one stand');
  store.undo();
  refuses('set_landing_stands', { groupId: 11, stands: ['12', '12'] }, 'STAND_TAKEN');
  const kept = store.state;
  does('set_flight_type', { groupId: 11, type: 'F-15C' });
  assert.deepEqual(standsOf(store.state, 11), [[null, null], [null, null]], 'another type may not fit there');
  store.undo();
  assert.equal(store.state, kept);
  const last = groupById(store.state, 11).route.length - 1;
  does('delete_waypoint', { groupId: 11, index: last });
  assert.deepEqual(standsOf(store.state, 11), [[null, null], [null, null]], 'it no longer lands there');
});

test('a peaceful flight has no weapon and no task, fires at nobody, looks for nobody and does not swerve', async () => {
  const { store, does, refuses } = await smallStore({ terrain }), route = [{ pos: at(30000, 0), altM: 3000 }];
  const { groupId } = does('add_flight', { ...VIPER, count: 1, peaceful: true, route });
  const made = toJS(table(store.state, groupId)), { payload } = [made.units].flat()[0] ?? made.units[1];
  assert.deepEqual([made.task, payload.gun, Object.keys(payload.pylons ?? {})], ['Nothing', 0, []]);
  const told = tasksAt(store.state, groupId, 0).map(({ option, value }) => [option, value]);
  assert.deepEqual(told, [['roe', 'hold'], ['reactionToThreat', 'none'], ['radar', 'never']]);
  refuses('add_flight', { ...VIPER, player: true, peaceful: true }, 'BAD_VALUE');
  refuses('add_flight', { ...VIPER, role: 'cap', peaceful: true }, 'BAD_VALUE');
});
