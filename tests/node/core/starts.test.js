/** Where a flight starts, and starts again: the stands, the pads, the seat of a game alone. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get, list, toJS } from '../../../src/core/lua.js';
import { check } from '../../../src/core/checks.js';
import { groupById } from '../../../src/core/views.js';
import { indexOf } from '../../../src/core/walk.js';
import { changedLines, handMadeTerrain, smallStore, tables, textsOf, undoesAll } from './helpers.js';

const at = (x, y) => ({ x, y });
const terrain = handMadeTerrain();
const table = (state, id) => indexOf(state.docs.mission.root).groups.get(id).table;
const unitOf = (state, id, i = 0) => toJS(list(get(table(state, id), 'units'))[i]);
const start = (state, id) => toJS(get(table(state, id), 'route', 'points', 1));
const ON_PAD = { side: 'red', country: 'USSR', type: 'Mi-8MT', count: 1, player: true, start: 'parkingCold' };
const HIP = { ...ON_PAD, airbaseId: 14 };

test('a flight that only starts its engines does not move, and needs no terrain', async () => {
  const { store, does } = await smallStore(),
    before = textsOf(store.state);
  const { stands } = does('set_start', { groupId: 11, start: 'parkingHot' });
  assert.deepEqual(stands, ['10', '11']);
  assert.deepEqual(changedLines(before.mission, textsOf(store.state).mission), {
    gone: ['["type"] = "TakeOffParking",', '["action"] = "From Parking Area",'],
    come: ['["type"] = "TakeOffParkingHot",', '["action"] = "From Parking Area Hot",'],
  });
  assert.deepEqual(does('set_start', { groupId: 14, start: 'parkingHot' }).stands, ['1']);
  undoesAll(store, before);
});

test('on another airfield it takes stands that fit, its route follows, and a neutral airfield joins its side', async () => {
  const { store, does } = await smallStore({ terrain });
  const { groupId } = does('add_flight', { ...HIP, route: [{ pos: at(9000, 90000) }] });
  does('set_airbase', { airbaseId: 16, side: 'neutrals' });
  const { stands, route, warnings } = does('set_start', { groupId, start: 'parkingCold', airbaseId: 16 });
  assert.deepEqual([stands, warnings.map(({ code }) => code)], [['14'], ['AIRBASE_JOINED_SIDE']]);
  assert.deepEqual([route[0].airbaseId, route[0].type, route[0].etaS], [16, 'parkingCold', 0]);
  assert.ok(route[1].etaS > 4000, 'the first leg is much longer now');
  const unit = unitOf(store.state, groupId);
  assert.deepEqual([unit.x, unit.y, unit.parking, unit.parking_id], [221670, -33260, '11', '14']);
  assert.ok(Math.abs(unit.heading) > 1.5, 'it faces the first leg');
  const checks = check(store.state, { terrain, tables });
  assert.ok(checks.filter(({ code }) => ['STAND_SHARED', 'WRONG_STAND'].includes(code)).every(({ ok }) => ok));
});

test('it can take back the stands that it leaves', async () => {
  const { does, refuses } = await smallStore({ terrain });
  assert.deepEqual(does('set_start', { groupId: 11, start: 'parkingCold', stands: ['11', '10'] }).stands, ['11', '10']);
  refuses('set_start', { groupId: 13, start: 'parkingCold', airbaseId: 16, stands: ['11'] }, 'STAND_TAKEN');
});

test('from a stand to the air and back: nothing of the former start is left', async () => {
  const { store, does } = await smallStore({ terrain });
  const { route } = does('set_start', { groupId: 11, start: 'air', pos: at(100000, -30000) });
  assert.deepEqual([route[0].type, route[0].airbaseId, route[0].altM, route[0].speedKmh], ['turningPoint', null, 6000, 792]);
  const [lead, wing] = [0, 1].map((i) => unitOf(store.state, 11, i));
  assert.deepEqual([lead.parking, lead.parking_id, lead.alt, lead.speed], [undefined, undefined, 6000, 220]);
  assert.notDeepEqual([lead.x, lead.y], [wing.x, wing.y]);
  assert.deepEqual(groupById(store.state, 11).x, 100000);
  const back = does('set_start', { groupId: 11, start: 'runway', airbaseId: 16 });
  assert.deepEqual([back.stands, back.route[0].type, back.route[0].airbaseId, back.route[0].altM], [null, 'runway', 16, 0]);
});

test('on the ground it keeps the heading that it is given, or its own', async () => {
  const { store, does } = await smallStore({ terrain });
  does('set_start', { groupId: 11, start: 'groundCold', pos: at(1000, 2000), headingDeg: 90 });
  const units = groupById(store.state, 11).units;
  assert.deepEqual(
    units.map(({ headingDeg }) => Math.round(headingDeg)),
    [90, 90],
  );
  assert.ok(Math.hypot(units[0].x - units[1].x, units[0].y - units[1].y) > 15, 'the wings do not touch');
});

test('a pad: the form of the DCS editor, one place for each helicopter, and no more than it holds', async () => {
  const { store, does, refuses } = await smallStore({ terrain });
  const { unitId: padId } = does('add_farp', { side: 'red', country: 'USSR', pos: at(1000, 2000), kind: 'farp', services: false });
  const { groupId, stands } = does('add_flight', { ...ON_PAD, padId, count: 3 });
  assert.deepEqual(stands, ['1', '2', '3']);
  const point = start(store.state, groupId);
  assert.deepEqual(
    [point.type, point.action, point.helipadId, point.linkUnit, point.airdromeId],
    ['TakeOffParking', 'From Parking Area', padId, padId, undefined],
  );
  assert.deepEqual(
    ['x', 'y', 'parking', 'parking_id'].map((key) => unitOf(store.state, groupId, 2)[key]),
    [1000, 2000, '3', '3'],
  );
  assert.deepEqual(refuses('set_start', { groupId: 15 + 1, start: 'parkingCold', padId: 81 }, 'NO_ROOM_ON_PAD'), {
    padId: 81,
    wanted: 3,
    room: 0,
  });
  // the one that is on a small pad comes too: its former pad is left behind
  assert.deepEqual(does('set_start', { groupId: 14, start: 'parkingHot', padId }).stands, ['4']);
  assert.equal(start(store.state, 14).helipadId, padId);
  assert.equal(refuses('set_start', { groupId: 14, start: 'runway', padId }, 'BAD_VALUE').field, 'padId');
  assert.deepEqual(does('set_start', { groupId: 14, start: 'parkingCold', airbaseId: 14 }).route[0].padUnitId, null);
});

test('a pad is a pad, of the side of the flight, and for helicopters', async () => {
  const { does, refuses } = await smallStore({ terrain });
  const { unitId: blue } = does('add_farp', { side: 'blue', country: 'USA', pos: at(1000, 2000), kind: 'invisible' });
  const why = (input) => refuses('add_flight', { ...ON_PAD, ...input }, 'WRONG_PAD').why;
  assert.equal(why({ padId: blue }), 'side');
  assert.equal(why({ padId: 61 }), 'notAPad');
  assert.equal(refuses('set_start', { groupId: 11, start: 'parkingCold', padId: blue }, 'WRONG_PAD').why, 'plane');
});

test('« Player » is one seat in a whole mission: the lead has it, and the others fly by themselves', async () => {
  const { store, does, refuses } = await smallStore({ terrain });
  const { groupId, unitIds } = does('add_flight', { ...HIP, count: 2, seat: 'Player' });
  assert.deepEqual(
    groupById(store.state, groupId).units.map(({ skill }) => skill),
    ['Player', 'High'],
  );
  assert.deepEqual(refuses('set_unit', { unitId: 111, skill: 'Player' }, 'PLAYER_TAKEN'), { unitId: unitIds[0] });
  does('set_unit', { unitId: unitIds[0], skill: 'Player' });
  does('set_unit', { unitId: unitIds[0], skill: 'Client' });
  does('set_unit', { unitId: 111, skill: 'Player' });
  refuses('add_flight', { ...HIP, player: false, seat: 'Player' }, 'BAD_VALUE');
});
