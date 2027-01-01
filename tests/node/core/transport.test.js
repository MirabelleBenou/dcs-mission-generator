/** Who goes aboard what, and what an aircraft can take: what is known, and what nobody knows. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blankMission } from '../../../src/core/blank.js';
import { get, list } from '../../../src/core/lua.js';
import { indexOf } from '../../../src/core/walk.js';
import { climbsAboard, hasCabin, hasHook, isInfantry, massLeft, menRoom, sharedOut, toShed } from '../../../src/core/transport.js';
import { groupById, tasksAt } from '../../../src/core/views.js';
import { ON_FOOT, smallStore, tables } from './helpers.js';

const at = (x, y) => ({ x, y });
const RED = { side: 'red', country: 'USSR' };
const tableOf = (state, id) => indexOf(state.docs.mission.root).groups.get(id).table;

test('infantry waits for a helicopter, a tank does not, and what nobody knows is left to its author', async () => {
  const types = ['Soldier M4', 'T-55', 'Soldier stinger', 'Mod soldier'];
  assert.deepEqual(types.map((type) => climbsAboard(tables, type)), [true, false, null, null]);
  const { does, refuses, store } = await smallStore();
  const wait = { index: 0, task: 'waitForTransport' };
  assert.equal(refuses('add_task', { groupId: 5, ...wait }, 'NOT_ON_FOOT').type, 'T-55');
  const put = (type) => does('add_group', { side: 'red', country: 'CJTF Red', pos: at(-22000, 80000), units: [{ type }] }).groupId;
  for (const type of ['Soldier AK', 'Soldier stinger']) does('add_task', { groupId: put(type), ...wait });
  assert.equal(isInfantry(tables, groupById(store.state, 5)), false);
});

test('a tank that waits for a helicopter already keeps what the file says, and it can be changed', async () => {
  const { does, store } = await smallStore(),
    point = { groupId: 5, index: 0 };
  for (const step of ON_FOOT) does(...step);
  const { taskIndex } = does('add_task', { ...point, task: 'waitForTransport' });
  does('set_unit', { unitId: 51, type: 'T-55' });
  does('change_task', { ...point, taskIndex, params: { radiusM: 300 } });
  assert.equal(tasksAt(store.state, 5, 0)[taskIndex].params.radiusM, 300);
});

test('what nobody knows is null, never no', () => {
  assert.deepEqual([hasCabin(tables, 'UH-1H'), hasCabin(tables, 'Ka-50')], [true, null]);
  assert.deepEqual([hasHook(tables, 'Mi-8MT'), hasHook(tables, 'SA342L')], [true, null]);
  assert.equal(menRoom(tables, 'UH-1H'), null);
  const read = { ...tables, transports: { ...tables.transports, aircraft: { 'Mi-8MT': { roomKg: 2450 } } } };
  assert.equal(menRoom(read, 'Mi-8MT'), 24);
});

test('troops are shared out one after the other, and by room as soon as the room of each is known', () => {
  const groups = [
    { id: 1, men: 4 },
    { id: 2, men: 8 },
    { id: 3, men: 8 },
    { id: 4, men: 3 },
  ];
  assert.deepEqual(sharedOut([{ id: 71, room: null }, { id: 72, room: 24 }], groups), { 71: [1, 3], 72: [2, 4] });
  // the largest first, each in the aircraft with the most room left
  assert.deepEqual(sharedOut([{ id: 71, room: 8 }, { id: 72, room: 24 }], groups), { 71: [1], 72: [2, 3, 4] });
  assert.deepEqual(sharedOut([{ id: 71, room: 12 }, { id: 72, room: 12 }], groups), { 71: [1, 2], 72: [3, 4] });
});

test('eight men are too many for a Huey with full tanks: what must come off is said', async () => {
  const { does, store } = await smallStore();
  const huey = { side: 'blue', country: 'USA', type: 'UH-1H', count: 1, player: true, start: 'groundCold', pos: at(20000, 0) };
  const { groupId } = does('add_flight', huey);
  does('set_payload', { groupId, pylons: {}, fuelShare: 1 });
  const table = tableOf(store.state, groupId),
    { leftKg } = massLeft(tables, list(get(table, 'units'))[0]);
  assert.equal(Math.round(leftKg), 796); // 4 310 − 2 883 − 631
  assert.equal(toShed(tables, 'helicopter', table, 700), null);
  assert.deepEqual(toShed(tables, 'helicopter', table, 800), { type: 'UH-1H', overKg: 4, weaponsKg: 0, fuelShare: 0.99 });
  assert.equal(toShed(tables, 'helicopter', table, 1300).fuelShare, null);
  does('set_payload', { groupId, fuelShare: 0.99 });
  assert.equal(toShed(tables, 'helicopter', tableOf(store.state, groupId), 800), null);
  assert.equal(toShed(tables, 'vehicle', tableOf(store.state, 5), 800), null);
});

test('the stocks of a new mission let their goods out as crates, those of a file stay as they are', async () => {
  const fresh = blankMission(tables, { theatre: 'Syria', date: { Year: 1985, Month: 6, Day: 1 }, startS: 28800 }),
    airports = get(fresh.docs.warehouses.root, 'airports');
  assert.ok(airports.keys.length && airports.keys.every((id) => get(airports, id, 'dynamicCargo') === true));
  const { store, does } = await smallStore(),
    before = store.state.docs.warehouses.root;
  const said = (root) => get(root, 'airports').keys.map((id) => get(root, 'airports', id, 'dynamicCargo'));
  const { unitId } = does('add_static', { ...RED, type: 'Invisible FARP', pos: at(-22000, 70000) });
  assert.deepEqual(said(store.state.docs.warehouses.root), said(before));
  assert.equal(get(store.state.docs.warehouses.root, 'warehouses', unitId, 'dynamicCargo'), true);
});
