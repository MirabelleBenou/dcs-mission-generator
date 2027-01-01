import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get, list, setIn, toJS } from '../../../src/core/lua.js';
import { withRoot } from '../../../src/core/state.js';
import { groupById } from '../../../src/core/views.js';
import { indexOf } from '../../../src/core/walk.js';
import { handMadeTerrain, smallStore } from './helpers.js';

const group = (id) => ({ kind: 'group', id });
const unit = (id) => ({ kind: 'unit', id });
const at = (x, y) => ({ x, y });
const TIGER = {
  side: 'blue',
  country: 'USA',
  type: 'F-5E-3',
  count: 1,
  player: true,
  start: 'air',
  pos: at(0, 0),
  route: [{ pos: at(9000, 0) }],
};
const FISHBED = { ...TIGER, side: 'red', country: 'USSR', type: 'MiG-21Bis', player: false };
const PARKED = { ...TIGER, start: 'parkingCold', airbaseId: 16, stands: ['13'], player: false };
const RUNWAY = { ...TIGER, start: 'runway', airbaseId: 16, player: false };
const without = (input, ...names) => Object.fromEntries(Object.entries(input).filter(([name]) => !names.includes(name)));
const scene = () => smallStore({ terrain: handMadeTerrain() });
const tableOf = (state, id) => indexOf(state.docs.mission.root).groups.get(id).table;
const callsigns = (state, id) => groupById(state, id).units.map((u) => u.callsign);

// ---------------------------------------------------------------- what is refused when a flight is put is refused when it is changed

test('a player keeps a seat in the aircraft that his becomes', async () => {
  const { store, does, refuses } = await scene();
  assert.equal(refuses('add_flight', { ...TIGER, type: 'B-52H' }, 'NOT_FLYABLE').type, 'B-52H');
  const { unitIds, groupId } = does('add_flight', TIGER);
  assert.equal(refuses('set_unit', { unitId: unitIds[0], type: 'B-52H' }, 'NOT_FLYABLE').type, 'B-52H');
  refuses('set_unit', { unitId: unitIds[0], type: 'B-52H', skill: 'Player' }, 'NOT_FLYABLE');
  does('set_unit', { unitId: unitIds[0], type: 'B-52H', skill: 'High' });
  assert.deepEqual([groupById(store.state, groupId).units[0].type, groupById(store.state, groupId).players], ['B-52H', 0]);
  refuses('set_unit', { unitId: unitIds[0], skill: 'Client' }, 'NOT_FLYABLE');
});

test('an aircraft on a stand becomes one that fits there', async () => {
  const { does, refuses } = await scene();
  const small = without(PARKED, 'pos');
  refuses('add_flight', { ...small, type: 'B-52H' }, 'WRONG_STAND');
  refuses('add_flight', small, 'WRONG_STAND');
  const { unitIds } = does('add_flight', { ...small, stands: ['12'] });
  assert.deepEqual(refuses('set_unit', { unitId: unitIds[0], type: 'B-52H' }, 'WRONG_STAND'), { stand: '12', type: 'B-52H' });
  does('set_unit', { unitId: unitIds[0], type: 'F-15C' });
});

const TASK = ['route', 'points', 1, 'task', 'params', 'tasks'];
const actionsOf = (table) => toJS(get(table, ...TASK)).map((t) => [t.auto, t.params.action?.params.name ?? t.key ?? t.id]);

test('a flight that becomes another type does the same thing, with what that type has for it', async () => {
  const { store, does } = await scene();
  const { unitIds, groupId, role } = does('add_flight', { ...TIGER, role: 'cap' }),
    [unitId] = unitIds,
    table = () => tableOf(store.state, groupId),
    said = () => ['frequency', 'task'].map((key) => get(table(), key)),
    payload = () => toJS(get(table(), 'units', 1, 'payload'));
  assert.deepEqual([role, said()], ['cap', [305, 'CAP']]);
  assert.deepEqual(
    does('set_unit', { unitId, type: 'MiG-21Bis' }).warnings.map((w) => w.code),
    ['FREQUENCY_CHANGED'],
  );
  // exactly what the type has when it is put for that role, but for the names
  const twin = does('add_flight', { ...FISHBED, player: true, role: 'cap' }),
    twinTable = tableOf(store.state, twin.groupId);
  assert.deepEqual(said(), [get(twinTable, 'frequency'), 'CAP']);
  assert.deepEqual(payload(), toJS(get(twinTable, 'units', 1, 'payload')));
  assert.deepEqual(actionsOf(table()), actionsOf(twinTable));
  assert.ok(Object.keys(payload().pylons).length > 0 && payload().fuel > 0);
  // a transport has no such role, and that is said
  const { warnings } = does('set_unit', { unitId, type: 'C-130', skill: 'High' });
  assert.deepEqual([warnings[0].code, get(table(), 'task')], ['OTHER_ROLE', 'Transport']);
});

test('a frequency that somebody chose stays as long as a radio takes it', async () => {
  const { store, does } = await scene();
  const { unitIds, groupId } = does('add_flight', TIGER),
    frequency = () => get(tableOf(store.state, groupId), 'frequency');
  does('set_group', { groupId, frequencyMhz: 251 });
  assert.deepEqual(does('set_unit', { unitId: unitIds[0], type: 'MiG-21Bis' }).warnings, []);
  assert.equal(frequency(), 251);
  does('set_group', { groupId, frequencyMhz: 130 });
  does('set_unit', { unitId: unitIds[0], type: 'F-5E-3' }); // no radio of a Tiger takes 130 MHz
  assert.equal(frequency(), 305);
});

test('the vehicles of a group change together, or those of one type, each in its place', async () => {
  const { store, does } = await scene(), units = [{ type: 'T-55', count: 3 }, { type: 'Ural-375', count: 1 }];
  const { groupId } = does('add_group', { side: 'red', country: 'USSR', pos: at(1000, 2000), units });
  const before = groupById(store.state, groupId), { unitIds } = does('set_group_type', { groupId, from: 'T-55', type: 'T-72B' });
  const after = groupById(store.state, groupId);
  assert.deepEqual(after.units.map(({ type }) => type), ['T-72B', 'T-72B', 'T-72B', 'Ural-375']);
  assert.deepEqual(unitIds, before.units.slice(0, 3).map(({ id }) => id));
  assert.deepEqual(after.units.map(({ x, y, name }) => [x, y, name]), before.units.map(({ x, y, name }) => [x, y, name]));
  assert.deepEqual(does('set_group_type', { groupId, type: 'Ural-375' }).unitIds.length, 3, 'who has the type already stays as he is');
});

test('the aircraft of a flight change together, in one step, and what the old type had goes away', async () => {
  const { store, does, refuses } = await scene();
  const { groupId } = does('add_flight', { ...TIGER, count: 4, role: 'cap' }),
    before = store.state,
    table = () => tableOf(store.state, groupId),
    each = (...path) => [1, 2, 3, 4].map((i) => toJS(get(table(), 'units', i, ...path)));
  const { warnings } = does('set_flight_type', { groupId, type: 'MiG-21Bis' });
  assert.deepEqual(
    warnings.map((w) => w.code),
    ['FREQUENCY_CHANGED'],
  );
  const twin = does('add_flight', { ...TIGER, type: 'MiG-21Bis', count: 4, role: 'cap' }),
    twinUnit = (...path) => toJS(get(tableOf(store.state, twin.groupId), 'units', 1, ...path));
  assert.deepEqual(new Set(each('type')), new Set(['MiG-21Bis']));
  for (const key of ['payload', 'livery_id', 'Radio']) for (const one of each(key)) assert.deepEqual(one, twinUnit(key), key);
  assert.deepEqual([get(table(), 'task'), get(table(), 'frequency')], ['CAP', get(tableOf(store.state, twin.groupId), 'frequency')]);
  store.undo();
  store.undo();
  assert.equal(store.state, before);
  // the type that it has already changes nothing, and one that its base has no room for changes nobody
  does('set_flight_type', { groupId, type: 'F-5E-3' });
  assert.equal(store.state, before);
  refuses('set_flight_type', { groupId, type: 'Mi-24P' }, 'UNKNOWN_TYPE');
});

test('one aircraft of a flight does not change alone, unless the file has several types there already', async () => {
  const { store, does, refuses } = await scene();
  const { unitIds, groupId } = does('add_flight', { ...TIGER, count: 3, role: 'cap' });
  refuses('set_unit', { unitId: unitIds[1], type: 'F-15C' }, 'MIXED_FLIGHT');
  const { root } = store.state.docs.mission,
    path = [...indexOf(root).groups.get(groupId).path, 'units', 1, 'type'];
  store.replace(withRoot(store.state, 'mission', setIn(root, path, 'F-4E-45MC')), 'x');
  const before = tableOf(store.state, groupId);
  does('set_unit', { unitId: unitIds[1], type: 'F-15C' });
  const after = tableOf(store.state, groupId);
  assert.deepEqual([get(after, 'task'), get(after, 'frequency')], [get(before, 'task'), get(before, 'frequency')]);
  assert.equal(get(after, ...TASK), get(before, ...TASK));
  assert.notDeepEqual(toJS(get(after, 'units', 2, 'payload')), toJS(get(before, 'units', 2, 'payload')));
  assert.equal(get(after, 'units', 3), get(before, 'units', 3));
});

// ---------------------------------------------------------------- stands that share a name

test('of two stands with one name, a flight takes the one that is free', async () => {
  const terrain = handMadeTerrain();
  terrain.airfields[0].stands[2].name = '10'; // as at four airfields of Syria
  const { store, does, refuses } = await smallStore({ terrain });
  const input = { ...without(PARKED, 'pos'), stands: ['10'] };
  const { groupId } = does('add_flight', input); // there is an aircraft on the first
  assert.equal(groupById(store.state, groupId).units[0].standId, '9');
  assert.equal(refuses('add_flight', input, 'STAND_TAKEN').stand, '10');
  assert.ok(does('check_mission', {}).findings.every(({ code }) => !code.includes('STAND')));
});

// ---------------------------------------------------------------- callsigns

test('one more aircraft takes the place that is free in its flight', async () => {
  const { store, does } = await scene();
  const { unitIds, groupId } = does('add_flight', { ...TIGER, count: 3 });
  const [first] = callsigns(store.state, groupId);
  does('delete_objects', { refs: [unit(unitIds[1])] });
  does('add_unit', { groupId });
  does('add_unit', { groupId });
  assert.deepEqual(
    callsigns(store.state, groupId).map((name) => [name.slice(0, -1), name.at(-1)]),
    ['1', '3', '2', '4'].map((place) => [first.slice(0, -1), place]),
  );
});

test('where a callsign is a number, one more aircraft takes one that nobody has', async () => {
  const { store, does } = await scene();
  const [a, b] = [does('add_flight', { ...FISHBED, count: 2 }), does('add_flight', FISHBED)];
  does('add_unit', { groupId: a.groupId });
  const all = [a, b].flatMap(({ groupId }) => callsigns(store.state, groupId));
  assert.equal(new Set(all).size, 4);
});

test('there is always a callsign: first one that nobody has, then one that the country has not, then the numbers after nine', async () => {
  const { store, does } = await scene();
  const flights = (country, count) =>
    does('apply_batch', {
      label: 'x',
      operations: Array.from({ length: count }, () => ({ op: 'add_flight', input: { ...TIGER, country, player: false } })),
    }).results.map(({ groupId }) => callsigns(store.state, groupId)[0]);
  const american = flights('USA', 80),
    french = flights('France', 3);
  assert.equal(new Set(american).size, 80);
  assert.ok(american.some((name) => /\D10\d$/.test(name)));
  assert.ok(french.every((name) => /\D[1-9]1$/.test(name)));
  const { groupId } = does('add_flight', { ...TIGER, callsign: 'Enfield12', player: false });
  assert.deepEqual(callsigns(store.state, groupId), ['Enfield121']);
});

test('where callsigns are names, that of an aircraft is that of its flight, and its last figure is its place', async () => {
  const { store, does, refuses } = await scene();
  const { groupId, unitIds } = does('add_flight', { ...TIGER, count: 3 });
  does('set_unit', { unitId: unitIds[1], callsign: 'Colt72' });
  assert.deepEqual(callsigns(store.state, groupId), ['Colt71', 'Colt72', 'Colt73']);
  assert.deepEqual(toJS(get(list(get(tableOf(store.state, groupId), 'units'))[2], 'callsign')), { 1: 4, 2: 7, 3: 3, name: 'Colt73' });
  assert.equal(refuses('set_unit', { unitId: unitIds[1], callsign: 'Colt71' }, 'BAD_CALLSIGN').place, 2);
  refuses('set_unit', { unitId: unitIds[1], callsign: '102' }, 'BAD_CALLSIGN');
  const { items } = does('list_equipment', { type: TIGER.type, what: 'callsigns', country: 'USA' });
  assert.deepEqual([items[0], items.includes('Colt')], ['Enfield', true]);
});

test('where they are numbers, each aircraft has its own, of three figures at most', async () => {
  const { store, does, refuses } = await scene();
  const { groupId, unitIds } = does('add_flight', { ...FISHBED, count: 2 });
  const [first] = callsigns(store.state, groupId);
  does('set_unit', { unitId: unitIds[1], callsign: '517' });
  assert.deepEqual(callsigns(store.state, groupId), [first, '517']);
  assert.equal(refuses('set_unit', { unitId: unitIds[1], callsign: '1517' }, 'BAD_CALLSIGN').names, null);
  refuses('set_unit', { unitId: unitIds[1], callsign: 'Colt72' }, 'BAD_CALLSIGN');
  assert.deepEqual(does('list_equipment', { type: FISHBED.type, what: 'callsigns', country: FISHBED.country }).items, []);
});

test('a number on the hull is written with three figures, and said when another aircraft of the country has it', async () => {
  const { store, does } = await scene();
  const [a, b] = [does('add_flight', { ...FISHBED, count: 2 }), does('add_flight', TIGER)];
  assert.deepEqual(does('set_unit', { unitId: a.unitIds[0], onboard: '7' }).warnings, []);
  assert.deepEqual(does('set_unit', { unitId: b.unitIds[0], onboard: '7' }).warnings, [], 'another country');
  const [warning] = does('set_unit', { unitId: a.unitIds[1], onboard: '07' }).warnings;
  const { name } = groupById(store.state, a.groupId).units[0];
  assert.deepEqual(warning, {
    code: 'ONBOARD_TAKEN',
    params: { onboard: '007', country: FISHBED.country, name },
    refs: [{ kind: 'unit', id: a.unitIds[0] }],
  });
});

// ---------------------------------------------------------------- copies

test('the copy of a flight that starts on the runway starts there too, on no stand', async () => {
  const { store, does } = await scene();
  const { groupId } = does('add_flight', { ...without(RUNWAY, 'pos'), count: 2 });
  const [copy] = does('duplicate_objects', { refs: [group(groupId)], to: at(0, 0) }).created;
  const [first, second] = [groupId, copy.id].map((id) => tableOf(store.state, id));
  const placeOf = (table) => list(get(table, 'units')).map((u) => ['x', 'y', 'parking', 'parking_id'].map((key) => get(u, key)));
  assert.deepEqual(placeOf(second), placeOf(first));
  assert.equal(get(second, 'route', 'points', 1, 'action'), 'From Runway');
});

test('the copy of a parked flight faces the first leg from its own stand', async () => {
  const { store, does } = await scene();
  const { groupId } = does('add_flight', { ...without(PARKED, 'pos'), stands: ['12'], route: [{ pos: at(221570, -20000) }] });
  const [copy] = does('duplicate_objects', { refs: [group(groupId)], to: at(0, 0) }).created;
  const { units, route } = groupById(store.state, copy.id);
  assert.notDeepEqual([units[0].x, units[0].y], [groupById(store.state, groupId).units[0].x, groupById(store.state, groupId).units[0].y]);
  const wanted = (Math.atan2(route[1].y - route[0].y, route[1].x - route[0].x) * 180) / Math.PI;
  assert.ok(Math.abs(units[0].headingDeg - ((wanted + 360) % 360)) < 0.01);
});
