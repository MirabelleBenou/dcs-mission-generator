/** Who goes aboard what, and what an aircraft can take: what is known, and what nobody knows. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blankMission } from '../../../src/core/blank.js';
import { get, list } from '../../../src/core/lua.js';
import { indexOf } from '../../../src/core/walk.js';
import { carriageOf } from '../../../src/core/carriage.js';
import { distance } from '../../../src/core/geo.js';
import { sentencesOf } from '../../../src/core/triggers/ours.js';
import { climbsAboard, crateRange, hasCabin, hasHook, isInfantry, liftersOf } from '../../../src/core/transport.js';
import { massLeft, menRoom, sharedOut, squadSizes, toShed } from '../../../src/core/transport.js';
import { groupById, groups, tasksAt } from '../../../src/core/views.js';
import { withTroops } from '../triggers/helpers.js';
import { ON_FOOT, handMadeTerrain, smallStore, tables } from './helpers.js';

const at = (x, y) => ({ x, y });
const RED = { side: 'red', country: 'USSR' },
  BLUE = { side: 'blue', country: 'CJTF Blue' };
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

test('men make as few squads as can be, and as even', () => {
  assert.deepEqual([squadSizes(8, 8), squadSizes(20, 8), squadSizes(9, 8), squadSizes(3, 1)], [[8], [7, 7, 6], [5, 4], [1, 1, 1]]);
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
  const light = toShed(tables, 'helicopter', table, 800);
  assert.deepEqual(light, { type: 'UH-1H', overKg: 4, weaponsKg: 0, fuelShare: 0.99, bareShare: null, mostKg: light.mostKg });
  // a third of its fuel is 210 kg: the other two thirds may come off for the men
  assert.ok(light.mostKg > 1200 && light.mostKg < 1230, `${light.mostKg} kg`);
  const heavy = toShed(tables, 'helicopter', table, 1300);
  assert.deepEqual([heavy.fuelShare, heavy.bareShare], [null, null]);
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

// ---------------------------------------------------------------- the gesture

const DROP = at(30000, 20000);
const [FIRST, SECOND, LIFT] = [15, 16, 17];
/** What each point of a group tells it, by name; what DCS puts there by itself is left out. */
function jobs(state, id) {
  const own = (i) => tasksAt(state, id, i).filter(({ auto }) => !auto);
  return groupById(state, id).route.map((_, i) => own(i).map(({ task }) => task));
}
const placed = async () => withTroops(await smallStore({ terrain: handMadeTerrain() }));

test('a flight of the AI gets two points and its orders, the men wait where it lands, and all of it goes away again', async () => {
  const { does, store } = await placed();
  does('add_waypoint', { groupId: LIFT, point: { pos: at(25000, 15000) } });
  const before = [FIRST, SECOND, LIFT].map((id) => JSON.stringify([groupById(store.state, id).route.length, jobs(store.state, id)]));
  const input = { groupIds: [FIRST, SECOND], flightId: LIFT, to: DROP, language: 'fr' },
    { how, squads, sentenceId, warnings } = does('carry_troops', input);
  assert.deepEqual([how, squads, sentenceId, warnings], ['ai', [FIRST, SECOND], null, []]);
  const { route } = groupById(store.state, LIFT);
  assert.deepEqual(route.map(({ name }) => name).slice(-2), ['PRISE', 'DÉPOSE']);
  assert.deepEqual(jobs(store.state, LIFT).slice(-2), [['pickUp'], ['dropOff']]);
  assert.deepEqual(jobs(store.state, FIRST), [['waitForTransport']]);
  const [{ params }] = tasksAt(store.state, LIFT, route.length - 2).filter(({ task }) => task === 'pickUp'),
    men = [FIRST, SECOND].flatMap((id) => groupById(store.state, id).units);
  assert.ok(men.every((man) => distance(man, params.pos) > 30 && distance(man, params.pos) < 300));
  const { from, to, ...carriage } = carriageOf(store.state, tables, SECOND);
  assert.deepEqual([carriage, from, to], [{ how: 'ai', flightId: LIFT, troops: [FIRST, SECOND] }, params.pos, DROP]);
  // one of them stays: the other is still taken
  does('leave_troops', { groupIds: [FIRST] });
  assert.deepEqual(carriageOf(store.state, tables, SECOND).troops, [SECOND]);
  assert.equal(carriageOf(store.state, tables, FIRST), undefined);
  does('leave_troops', { groupIds: [SECOND] });
  const after = [FIRST, SECOND, LIFT].map((id) => JSON.stringify([groupById(store.state, id).route.length, jobs(store.state, id)]));
  assert.deepEqual(after, before);
});

test('a flight of players gets the sentence; another gesture changes the flight, and leaves nothing of the first one', async () => {
  const { does, store } = await placed();
  const flight = { type: 'UH-1H', count: 1, player: true };
  const made = does('carry_troops', { groupIds: [FIRST], flight, to: DROP, manKg: 90, language: 'fr' });
  assert.equal(made.how, 'sentence');
  const pilots = groupById(store.state, made.flightId),
    middle = groupById(store.state, FIRST);
  assert.ok(pilots.players === 1 && distance(pilots, middle) < 250);
  const [sentence] = sentencesOf(store.state, tables);
  assert.deepEqual([sentence.values.troops, sentence.values.manKg, sentence.name], [[FIRST], 90, 'Emmener des troupes']);
  assert.ok(Object.values(sentence.values).includes('Dépose'));
  does('carry_troops', { groupIds: [FIRST], flightId: LIFT, to: DROP });
  assert.deepEqual(sentencesOf(store.state, tables), []);
  assert.deepEqual(carriageOf(store.state, tables, FIRST).flightId, LIFT);
  does('carry_troops', { groupIds: [FIRST, SECOND], flightId: made.flightId, to: DROP });
  assert.deepEqual(jobs(store.state, FIRST), [[]]);
  assert.equal(sentencesOf(store.state, tables).length, 1);
  store.undo();
  assert.equal(carriageOf(store.state, tables, FIRST).flightId, LIFT);
});

test('a group that is too large is made into squads where it stands, and no man is lost or doubled', async () => {
  const { does, store } = await placed();
  const many = { ...BLUE, name: 'MANY', pos: at(25000, 10000), units: [{ type: 'Soldier M4', count: 20 }], spacingM: 8 },
    { groupId } = does('add_group', many),
    men = groupById(store.state, groupId).units;
  const { squads, warnings } = does('carry_troops', { groupIds: [groupId], flightId: LIFT, to: DROP });
  const parts = squads.map((id) => groupById(store.state, id));
  assert.deepEqual(parts.map(({ units }) => units.length), [7, 7, 6]);
  assert.deepEqual(parts.map(({ name }) => name), ['MANY', 'MANY-2', 'MANY-3']);
  assert.deepEqual(parts.flatMap(({ units }) => units.map(({ id, x, y }) => [id, x, y])), men.map(({ id, x, y }) => [id, x, y]));
  assert.ok(parts.every(({ x, y, units: [first] }) => x === first.x && y === first.y));
  assert.deepEqual(warnings.map(({ code }) => code), ['MORE_SQUADS_THAN_AIRCRAFT']);
});

test('a new flight of the AI comes from a few kilometres away, takes them and goes on', async () => {
  const { does, store } = await placed();
  const flight = { type: 'Mi-8MT', count: 1, player: false, country: 'CJTF Blue' },
    { flightId } = does('carry_troops', { groupIds: [FIRST], flight, to: DROP });
  assert.deepEqual(jobs(store.state, flightId), [[], ['pickUp'], ['dropOff'], []]);
  const [start] = groupById(store.state, flightId).route;
  assert.ok(start.altM > 0 && distance(start, groupById(store.state, FIRST)) > 5000);
});

test('a crate has the mass of its type, or the one that it is given, and keeps it in the file', async () => {
  const { does, store, refuses } = await smallStore();
  const { groupId } = does('add_static', { ...BLUE, type: 'ammo_cargo', pos: at(20000, 0) });
  const lookNow = () => groupById(store.state, groupId).units[0].look;
  assert.deepEqual([lookNow().mass, lookNow().canCargo, lookNow().shape_name], [1500, true, 'ammo_box_cargo']);
  does('set_load', { groupId, massKg: 900 });
  assert.equal(lookNow().mass, 900);
  const heavy = does('add_static', { ...BLUE, type: 'barrels_cargo', pos: at(20100, 0), massKg: 320 });
  assert.equal(groupById(store.state, heavy.groupId).units[0].look.mass, 320);
  // another type has its own mass, and a building has none
  does('set_unit', { unitId: groupById(store.state, groupId).units[0].id, type: 'm117_cargo' });
  assert.equal(lookNow().mass, 840);
  does('set_unit', { unitId: groupById(store.state, groupId).units[0].id, type: 'FARP Tent' });
  assert.deepEqual([lookNow().mass, lookNow().canCargo], [undefined, undefined]);
  assert.deepEqual(refuses('set_load', { groupId: heavy.groupId, massKg: 20000 }, 'BAD_VALUE').maximum, 10000);
  const read = { ...tables, statics: { types: { ...tables.statics.types, barrels_cargo: { rangeKg: [100, 480] } } } };
  assert.deepEqual(crateRange(read, 'barrels_cargo'), { minKg: 100, maxKg: 480, known: true });
});

test('who can lift a load is told by what each can still take, and what nobody knows is said', async () => {
  const { does, store } = await smallStore();
  const put = (type) => does('add_flight', { ...BLUE, type, count: 1, player: false, start: 'groundCold', pos: at(20000, 0) }).groupId;
  for (const type of ['Mi-8MT', 'SA342L']) does('set_payload', { groupId: put(type), fuelShare: 1, pylons: {} });
  put('CH-53E');
  const flights = groups(store.state).filter(({ side }) => side === 'blue');
  const all = liftersOf(tables, flights, (id) => tableOf(store.state, id), 1500);
  assert.deepEqual(
    all.map(({ type, hook, lifts }) => [type, hook, lifts]),
    [
      ['Mi-8MT', true, true],
      ['SA342L', null, false],
      ['CH-53E', null, null],
    ],
  );
  assert.equal(all[0].leftKg, 2205);
});
