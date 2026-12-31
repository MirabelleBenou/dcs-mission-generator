/** Ships: put, moved with what is on them, sent somewhere; flights on their deck; their beacons; the helicopter that guards them. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { windOnDeck } from '../../../src/core/deck-wind.js';
import { distance, headingTo, offset } from '../../../src/core/geo.js';
import { assign, get, list, setIn, toJS } from '../../../src/core/lua.js';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { rescueOf } from '../../../src/core/rescue.js';
import { freeBeacons, shipRadio, tacanMhz } from '../../../src/core/ships.js';
import { check } from '../../../src/core/checks.js';
import { findGroup, mapUnits, saveGroup } from '../../../src/core/edit.js';
import { withMeta } from '../../../src/core/state.js';
import { runOperation } from '../../../src/core/ops/registry.js';
import { groupById, groupOfUnit, groups, tasksAt } from '../../../src/core/views.js';
import { indexOf } from '../../../src/core/walk.js';
import { handMadeTerrain, smallMission, tables } from './helpers.js';

const at = (x, y) => ({ x, y });
const SEA = at(-340000, 0);
const terrain = handMadeTerrain();
const stennis = { side: 'blue', country: 'USA', pos: SEA, units: [{ type: 'Stennis' }, { type: 'PERRY' }], speedKmh: 45 };
const EAST = [{ pos: at(-340000, 60000) }];
const near = (a, b, limit = 0.5) => assert.ok(distance(a, b) < limit, `${JSON.stringify(a)} is not at ${JSON.stringify(b)}`);

/** A mission with a carrier in it, and what runs an operation on it. */
async function atSea(route = EAST) {
  const box = { state: await smallMission() };
  box.does = (name, input) => {
    const result = runOperation({ state: box.state, terrain, tables }, name, input);
    box.state = result.state;
    return result;
  };
  box.refused = (name, input, code, params = {}) => assert.throws(() => runOperation({ state: box.state, terrain, tables }, name, input),
    (error) => error.code === code && Object.entries(params).every(([key, value]) => error.params[key] === value));
  const { groupId, unitIds: [carrier, frigate] } = box.does('add_ships', { ...stennis, route });
  return { box, groupId, carrier, frigate };
}
const table = (state, id) => indexOf(state.docs.mission.root).groups.get(id).table;
const hornets = (padId, more) => ({
  side: 'blue', country: 'USA', type: 'FA-18C_hornet', count: 4, player: true, start: 'parkingCold', padId,
  route: [{ pos: at(-330000, 30000) }, { pos: SEA, type: 'land', padId }], ...more,
});
/** One that starts in the air and comes down on the ship. */
function coming(shipId) {
  const { padId: _, ...flight } = hornets(shipId, { count: 1, start: 'air', pos: at(-330000, 20000) });
  return flight;
}

test('a group of ships has the fields that the DCS editor writes, the beacons of its carrier and its stock', async () => {
  const { box, groupId, carrier, frigate } = await atSea();
  const made = toJS(table(box.state, groupId));
  assert.deepEqual(Object.keys(made).sort(), ['groupId', 'hidden', 'lateActivation', 'name', 'route', 'start_time', 'tasks',
    'uncontrollable', 'units', 'visible', 'x', 'y']);
  assert.deepEqual(Object.keys(made.units[0]).sort(), ['frequency', 'heading', 'modulation', 'name', 'type', 'unitId', 'x', 'y']);
  assert.equal(made.units[0].frequency, 308000000);
  assert.deepEqual(Object.keys(made.route.points[0]).sort(), ['ETA', 'ETA_locked', 'action', 'alt', 'alt_type', 'formation_template',
    'name', 'speed', 'speed_locked', 'task', 'type', 'x', 'y']);
  const told = tasksAt(box.state, groupId, 0);
  assert.deepEqual(told.map(({ task }) => task), ['tacan', 'icls', 'link4', 'acls']);
  assert.deepEqual(told[0].params, { channel: 74, band: 'X', callsign: 'STN' });
  const { action } = made.route.points[0].task.params.tasks[0].params;
  assert.deepEqual(action, { id: 'ActivateBeacon', params: { type: 4, AA: false, callsign: 'STN', modeChannel: 'X', channel: 74, system: 3,
    unitId: carrier, bearing: true, frequency: 1161000000 } });
  const stock = (id) => get(box.state.docs.warehouses.root, 'warehouses', id);
  assert.equal(get(stock(carrier), 'coalition'), 'blue');
  assert.ok(stock(frigate), 'a frigate with a pad has one too');
  assert.equal(Math.round(groupById(box.state, groupId).headingDeg), 90);
});

test('two carriers of one class do not answer on one channel, and a ship has only what it was given', async () => {
  const { box } = await atSea();
  const { groupId } = box.does('add_ships', { ...stennis, pos: at(-360000, 0) });
  assert.equal(tasksAt(box.state, groupId, 0)[0].params.channel, 75);
  const { groupId: silent } = box.does('add_ships', { ...stennis, pos: at(-380000, 0), beacons: false });
  assert.equal(tasksAt(box.state, silent, 0).length, 0);
});

test('after the last channel comes the first that nobody has', () => {
  const taken = { tacan: [126, 1, 2], icls: [20], link4: [399.5, 225] };
  const wanted = { tacan: { channel: 126, band: 'X' }, icls: { channel: 20 }, link4: { mhz: 399.5 }, acls: {} };
  assert.deepEqual(freeBeacons(wanted, taken), { tacan: { channel: 3, band: 'X' }, icls: { channel: 1 }, link4: { mhz: 226.5 }, acls: {} });
  assert.equal(freeBeacons({ link4: { mhz: 400 } }, taken).link4.mhz, 226, 'half a megahertz away is not free');
});

test('a ship stays on the water: its hull, its route, and away from the others', async () => {
  const { box, groupId } = await atSea();
  box.refused('add_ships', { ...stennis, pos: at(-299000, 0) }, 'BAD_GROUND', { why: 'land' });
  box.refused('add_ships', { ...stennis, pos: at(-300100, 0), headingDeg: 0 }, 'BAD_GROUND', { why: 'land' });
  box.does('add_ships', { ...stennis, units: [{ type: 'Stennis' }], pos: at(-300100, 0), headingDeg: 90 });
  box.refused('add_ships', { ...stennis, pos: at(-360000, 0), spacingM: 100 }, 'TOO_TIGHT', { minimum: 236 });
  box.refused('set_route', { groupId, points: [{ pos: at(-250000, 0) }] }, 'BAD_GROUND', { why: 'land' });
  box.refused('move_objects', { refs: [{ kind: 'group', id: groupId }], to: at(0, 0) }, 'BAD_GROUND', { why: 'land' });
});

test('four aircraft start from the four places of the deck, tied to the ship; a fifth has none, and it is said', async () => {
  const { box, carrier } = await atSea();
  const { groupId, stands, warnings } = box.does('add_flight', hornets(carrier));
  assert.deepEqual(stands, ['1', '2', '3', '4']);
  assert.ok(!warnings.some(({ code }) => code === 'DECK_CROWDED'));
  const { route, units } = toJS(table(box.state, groupId));
  for (const { linkUnit, helipadId, airdromeId } of [route.points[0], route.points[2]])
    assert.deepEqual([linkUnit, helipadId, airdromeId], [carrier, carrier, undefined]);
  assert.deepEqual([route.points[0].type, route.points[2].type], ['TakeOffParking', 'Land']);
  units.forEach((unit) => near(unit, SEA));
  const late = box.does('add_flight', hornets(carrier, { count: 1, start: 'runway' }));
  assert.deepEqual(late.warnings.find(({ code }) => code === 'DECK_CROWDED').params, { padId: carrier, wanted: 1, room: 0 });
  const { route: way, units: [only] } = toJS(table(box.state, late.groupId));
  assert.deepEqual([way.points[0].type, way.points[0].action, way.points[0].helipadId], ['TakeOff', 'From Runway', carrier]);
  assert.equal(only.parking, undefined);
});

test('a deck takes what DCS lets on it', async () => {
  const { box, carrier, frigate } = await atSea();
  box.refused('add_flight', hornets(carrier, { type: 'F-15C', player: false }), 'WRONG_PAD', { why: 'deck' });
  box.refused('add_flight', hornets(frigate), 'WRONG_PAD', { why: 'deck' });
  box.does('add_flight', { ...hornets(frigate), type: 'SH-60B', count: 1, player: false });
  box.refused('add_flight', { ...hornets(carrier), side: 'red', country: 'USSR', type: 'Mi-24P' }, 'WRONG_PAD', { why: 'side' });
});

test('a ship that moves or turns takes its flights with it, at both ends of their route', async () => {
  const { box, groupId, carrier } = await atSea([]);
  const { groupId: flight } = box.does('add_flight', hornets(carrier));
  box.does('move_objects', { refs: [{ kind: 'group', id: groupId }], to: at(-350000, 5000) });
  const { units, route } = groupById(box.state, flight);
  units.forEach((unit) => near(unit, at(-350000, 5000)));
  near(route[0], at(-350000, 5000));
  near(route.at(-1), at(-350000, 5000));
  near(route[1], at(-330000, 30000));
  box.refused('move_objects', { refs: [{ kind: 'group', id: flight }], to: SEA }, 'PARKED');
});

test('a thing on the deck keeps its place on it when the ship turns', async () => {
  const { box, groupId, carrier } = await atSea([]);
  const { groupId: tug } = box.does('add_static', { side: 'blue', country: 'USA', type: 'F-14B', pos: at(1000, 2000), headingDeg: 30 });
  const deck = offset(SEA, 0, 60, 20), root = box.state.docs.mission.root, { path, table: loose } = indexOf(root).groups.get(tug);
  const { setIn, assign } = await import('../../../src/core/lua.js');
  const { withRoot } = await import('../../../src/core/state.js');
  const tied = setIn(setIn(assign(loose, { ...deck, linkOffset: true }), ['units', 1], assign(get(loose, 'units', 1), deck)),
    ['route', 'points', 1], assign(get(loose, 'route', 'points', 1), { ...deck, linkUnit: carrier }));
  box.state = withRoot(box.state, 'mission', setIn(root, path, tied));
  box.does('rotate_objects', { refs: [{ kind: 'group', id: groupId }], headingDeg: 90 });
  near(groupById(box.state, tug), offset(SEA, 90, 60, 20));
  assert.equal(Math.round(groupById(box.state, tug).headingDeg), 120);
});

test('the helicopter flies beside the ship at its hours, and follows its route when it changes', async () => {
  const { box, groupId, carrier } = await atSea([...EAST, { pos: at(-370000, 60000) }]);
  const { groupId: guard } = box.does('set_rescue', { unitId: carrier, on: true });
  assert.equal(rescueOf(box.state, carrier), guard);
  const check = () => {
    const [ship, heli] = [groupOfUnit(box.state, carrier), groupById(box.state, guard)];
    assert.equal(heli.units[0].type, 'UH-60A');
    ship.route.forEach((point, i) => {
      // on its station at each point at its hour, 160 m behind the stern and off the side; at a corner once more, seconds later
      const there = heli.route.slice(0, -1).filter((own) => Math.abs(point.etaS - own.etaS) < 1);
      assert.equal(there.length, 1, `at point ${i}`);
      assert.ok(Math.abs(distance(point, there[0]) - 382) < 1, `${distance(point, there[0])} m at point ${i}`);
      const more = heli.route.slice(0, -1).filter((own) => own.etaS - point.etaS >= 1 && own.etaS - point.etaS < 60);
      assert.equal(more.length, i === 1 ? 1 : 0, `the second at point ${i}`);
    });
    for (const point of heli.route) assert.deepEqual([point.altM, point.altRef], [60, 'MSL']);
    const from = headingTo(ship.units[0], heli.route[0]) - ship.headingDeg;
    assert.equal(Math.round((from + 360) % 360), 149);
    assert.deepEqual(tasksAt(box.state, guard, heli.route.length - 1).map(({ task }) => task), ['orbit']);
  };
  check();
  box.does('move_waypoint', { groupId, index: 1, to: at(-345000, 70000) });
  check();
  box.does('set_waypoint', { groupId, index: 2, speedKmh: 30 });
  check();
  box.does('move_objects', { refs: [{ kind: 'group', id: groupId }], byBearingDeg: 180, byDistanceM: 3000 });
  check();
  box.does('delete_objects', { refs: [{ kind: 'group', id: groupId }], evenIfReferenced: true });
  assert.equal(groupById(box.state, guard).meta.rescueOf, undefined);
});

test('the rescue goes away when it is asked to, and is of the country and of the year', async () => {
  const { box, carrier } = await atSea([]);
  const { groupId: guard } = box.does('set_rescue', { unitId: carrier, on: true });
  assert.equal(groupById(box.state, guard).route.length, 1);
  const { groupId: other } = box.does('set_rescue', { unitId: carrier, on: true, type: 'UH-1H' });
  assert.equal(groupById(box.state, other).units[0].type, 'UH-1H');
  assert.equal(groupById(box.state, guard)?.units[0].type === 'UH-60A', false);
  box.refused('set_rescue', { unitId: carrier, on: true, type: 'Ka-27' }, 'NO_RESCUE_TYPE');
  assert.equal(box.does('set_rescue', { unitId: carrier, on: false }).groupId, null);
  assert.equal(rescueOf(box.state, carrier), null);
});

test('a ship is turned into the wind, with some 25 knots on its deck', async () => {
  const { box, groupId } = await atSea();
  const winds = [[0, 20], [2000, 25], [8000, 30]].map(([altM, speedKmh]) => ({ altM, fromDeg: 180, speedKmh }));
  box.does('set_weather', { mode: 'simple', sky: 'clear', winds });
  assert.equal(windOnDeck(box.state, groupById(box.state, groupId)).isIntoWind, false);
  box.does('turn_into_wind', { groupId });
  const now = windOnDeck(box.state, groupById(box.state, groupId));
  assert.ok(now.isIntoWind);
  assert.ok(Math.abs(now.alongKmh - 46) < 1 && Math.abs(now.acrossKmh) < 1, JSON.stringify(now));
});

test('set_ship changes one beacon and leaves the others, and comes back from the file as it was', async () => {
  const { box, groupId, carrier } = await atSea();
  box.does('set_ship', { unitId: carrier, frequencyMhz: 310, tacan: { channel: 20, band: 'X', callsign: 'ABC' }, link4: null });
  const told = tasksAt(box.state, groupId, 0);
  assert.deepEqual(told.map(({ task }) => task), ['tacan', 'icls', 'acls']);
  assert.equal(told[0].params.channel, 20);
  const { groupId: guard } = box.does('set_rescue', { unitId: carrier, on: true });
  box.does('add_flight', hornets(carrier));
  const again = await openMiz(await saveMiz(box.state));
  assert.equal(rescueOf(again, carrier), guard);
  assert.equal(list(get(table(again, groupId), 'units')).length, 2);
  assert.equal(get(list(get(table(again, groupId), 'units'))[0], 'frequency'), 310000000);
});

test('a copy of a carrier answers on channels of its own', async () => {
  const before = runOperation({ state: await smallMission(), terrain, tables }, 'add_ships', stennis);
  const run = (name, input, state = before.state) => runOperation({ state, terrain, tables }, name, input);
  const copy = run('duplicate_objects', { refs: [{ kind: 'group', id: before.groupId }], to: at(-340000, 20000) });
  const [{ id }] = copy.created, [one, two] = [before.groupId, id].map(groupId => groupById(copy.state, groupId).units[0].id);
  const [old, made] = [one, two].map(unit => shipRadio(copy.state, unit));
  assert.ok(made.tacan && made.icls, 'the copy has its beacons, on its own unit');
  assert.notEqual(made.tacan.channel, old.tacan.channel);
  assert.notEqual(made.icls.channel, old.icls.channel);
  assert.equal(old.link4.mhz, 336);
  assert.equal(made.link4.mhz, 337, 'and its data link on a frequency of its own');
  const third = run('duplicate_objects', { refs: [{ kind: 'group', id }], to: at(-340000, 40000) }, copy.state), [again] = third.created;
  assert.equal(shipRadio(third.state, groupById(third.state, again.id).units[0].id).link4.mhz, 338);
  const [start] = list(get(table(copy.state, id), 'route', 'points'));
  const beacon = list(get(start, 'task', 'params', 'tasks')).map(task => get(task, 'params', 'action', 'params'))
    .find(params => get(params, 'bearing') !== undefined);
  assert.equal(get(beacon, 'frequency'), tacanMhz(made.tacan.channel, made.tacan.band) * 1e6);
});

test('a thing of the deck that is put back stays on the deck, where the ship is now', async () => {
  let state = await smallMission();
  const run = (name, input) => {
    const result = runOperation({ state, terrain, tables }, name, input);
    state = result.state;
    return result;
  };
  const { groupId, unitIds: [padId] } = run('add_ships', stennis);
  const made = run('add_static', { side: 'blue', country: 'USA', type: 'FARP Tent', pos: at(-260000, 0) });
  // a thing tied to the deck, as a mission of the editor has it
  const group = indexOf(state.docs.mission.root).groups.get(made.groupId), here = { x: -339950, y: 20 };
  const [start] = list(get(group.table, 'route', 'points'));
  const tied = assign(setIn(group.table, ['units', 1], assign(get(group.table, 'units', 1), here)), here);
  state = saveGroup(state, group, setIn(tied, ['route', 'points', 1], assign(start, { ...here, linkUnit: padId })));
  state = await openMiz(await saveMiz(withMeta(state, { groups: {} }))); // as a mission that comes from a file
  run('set_unit', { unitId: groupById(state, made.groupId).units[0].id, name: 'Tente du pont' });
  const place = () => groupById(state, made.groupId).units[0];
  run('move_objects', { refs: [{ kind: 'group', id: groupId }], byBearingDeg: 0, byDistanceM: 3000 });
  near(place(), at(-336950, 20));
  run('restore_group', { groupId: made.groupId });
  near(place(), at(-336950, 20));
});

test('a ship that changes sides takes its rescue helicopter along, or says what became of it', async () => {
  let state = await smallMission();
  const run = (name, input) => {
    const result = runOperation({ state, terrain, tables }, name, input);
    state = result.state;
    return result;
  };
  const { groupId, unitIds: [unitId] } = run('add_ships', { ...stennis, units: [{ type: 'Ship_Tilde_Supply' }] });
  run('set_rescue', { unitId, on: true, name: 'Secours en mer' });
  assert.equal(groupById(state, rescueOf(state, unitId)).name, 'Secours en mer');
  run('set_country_side', { country: 'Russia', side: 'red' });
  const changed = run('change_side', { groupId, country: 'Russia' });
  assert.equal(changed.side, 'red');
  // Russia has no helicopter of the American kind: its own takes the place, under the same name, or none, and it is said
  const guard = rescueOf(state, unitId);
  assert.ok(changed.warnings.some(({ code }) => code.startsWith('RESCUE_')));
  if (guard !== null) assert.equal(groupById(state, guard).side, 'red');
  assert.ok(!groups(state).some(group => group.side === 'blue' && group.name === 'Secours en mer'));
});

test('a flight keeps its deck only with a type that the ship takes, and a ship its type only with one that takes its flights', async () => {
  const { box, carrier, frigate } = await atSea([]);
  const { groupId: flight } = box.does('add_flight', hornets(carrier));
  const { groupId: alone } = box.does('add_flight', hornets(carrier, { count: 1, start: 'runway' }));
  const { groupId: guest } = box.does('add_flight', coming(carrier));
  box.refused('set_flight_type', { groupId: flight, type: 'F-15C' }, 'WRONG_PAD', { why: 'deck', type: 'F-15C', groupId: flight });
  box.refused('set_unit', { unitId: groupById(box.state, alone).units[0].id, type: 'F-15C' }, 'WRONG_PAD', { why: 'deck' });
  box.refused('set_flight_type', { groupId: guest, type: 'F-15C' }, 'WRONG_PAD', { why: 'deck', padId: carrier });
  box.does('set_flight_type', { groupId: flight, type: 'F-14B' });
  box.refused('set_unit', { unitId: carrier, type: 'PERRY' }, 'WRONG_PAD', { why: 'aboard', ship: 'PERRY', padId: carrier });
  box.does('set_unit', { unitId: carrier, type: 'CVN_71' });
  const { groupId: helicopter } = box.does('add_flight', { ...hornets(frigate), type: 'SH-60B', count: 1, player: false });
  box.does('set_unit', { unitId: frigate, type: 'TICONDEROG' });
  assert.equal(groupById(box.state, helicopter).route[0].padUnitId, frigate);
});

test('a flight on a deck that does not take it is said, in a mission that was opened too', async () => {
  const { box, carrier } = await atSea([]);
  const { groupId: flight } = box.does('add_flight', hornets(carrier));
  const wrong = (state) => check(state, { terrain, tables }).find(({ code }) => code === 'WRONG_DECK');
  assert.equal(wrong(box.state).state, 'good');
  const placement = findGroup(box.state, flight);
  const eagles = saveGroup(box.state, placement, mapUnits(placement.table, () => ({ type: 'F-15C' })));
  const opened = await openMiz(await saveMiz(eagles));
  for (const state of [eagles, opened.state ?? opened]) {
    const { state: said, params: { found }, refs } = wrong(state);
    assert.deepEqual([said, found.length, refs], ['toSee', 1, [{ kind: 'group', id: flight }]]);
    assert.deepEqual([found[0].type, found[0].ship], ['F-15C', 'Stennis']);
  }
});

test('the copy of a carrier has the copies of its flights on its deck, on the same places, and of those that come back', async () => {
  const { box, groupId, carrier } = await atSea([]), to = at(-360000, -20000);
  const add = (more) => box.does('add_flight', hornets(carrier, more)).groupId;
  const flights = [add({ count: 2 }), add({ count: 1, start: 'runway' }), box.does('add_flight', coming(carrier)).groupId];
  const refs = [...flights, groupId].map((id) => ({ kind: 'group', id })), before = groupById(box.state, flights[0]);
  // by the first of them: a flight on the deck is where its ship is
  const { created, left } = box.does('duplicate_objects', { refs, to });
  assert.deepEqual([created.length, left], [4, []]);
  const [cold, catapult, back, ship] = created.map(({ id }) => groupById(box.state, id));
  const [{ id: deck }] = ship.units;
  assert.equal(ship.category, 'ship');
  near(ship.units[0], to);
  for (const { route, units } of [cold, catapult]) {
    assert.deepEqual([route[0].padUnitId, route.at(-1).padUnitId], [deck, deck]);
    [...units, route[0], route.at(-1)].forEach((place) => near(place, to));
  }
  assert.equal(back.route.at(-1).padUnitId, deck);
  near(back.route.at(-1), to);
  assert.deepEqual(cold.units.map(({ stand }) => stand), before.units.map(({ stand }) => stand));
  assert.equal(new Set(cold.units.map(({ stand }) => stand)).size, 2);
  // without its ship, a parked flight has no other place there
  box.refused('duplicate_objects', { refs: [{ kind: 'group', id: flights[0] }], to }, 'NO_FREE_STAND');
});

test('a ship that goes away for good leaves its flights in the air, tied to nothing', async () => {
  const { box, groupId, carrier } = await atSea([]);
  const { groupId: flight } = box.does('add_flight', hornets(carrier));
  const { groupId: guest } = box.does('add_flight', coming(carrier));
  box.does('set_group', { groupId: flight, locked: true });
  box.refused('delete_objects', { refs: [{ kind: 'group', id: groupId }], evenIfReferenced: true }, 'LOCKED', { id: flight });
  box.does('set_group', { groupId: flight, locked: false });
  const { warnings } = box.does('delete_objects', { refs: [{ kind: 'group', id: groupId }], evenIfReferenced: true });
  for (const id of [flight, guest]) {
    const { route, units } = groupById(box.state, id);
    assert.ok(route.every(({ padUnitId, altM, type }) => padUnitId === null && altM > 0 && type === 'turningPoint'), JSON.stringify(route));
    assert.ok(units.every(({ stand }) => !stand));
  }
  assert.deepEqual(warnings.filter(({ code }) => code === 'DECK_GONE').map(({ refs: [{ id }] }) => id), [flight, guest]);
  assert.deepEqual(check(box.state, { terrain, tables }).filter(({ code, state }) => code === 'TARGET_GONE' && state === 'toSee'), []);
});

test('a rescue helicopter that is put on the deck stays on it when the ship moves, then goes to its station', async () => {
  for (const route of [[], EAST]) {
    const { box, groupId, carrier } = await atSea(route);
    const { groupId: guard } = box.does('set_rescue', { unitId: carrier, on: true });
    const onDeck = () => {
      const ship = groupOfUnit(box.state, carrier), heli = groupById(box.state, guard), [first, station] = heli.route;
      assert.deepEqual([first.padUnitId, first.type, first.altM, heli.units[0].altM ?? 0], [carrier, 'parkingHot', 0, 0]);
      near(heli.units[0], ship.units[0]);
      near(first, ship.units[0]);
      assert.equal(heli.route.length, Math.max(route.length, 1) + (route.length ? 3 : 1));
      assert.equal(station.altM, 60);
      assert.equal(Math.round(distance(station, ship.units[0])), route.length ? 382 : 1500);
      assert.deepEqual(tasksAt(box.state, guard, heli.route.length - 1).map(({ task }) => task), ['orbit']);
    };
    box.does('set_start', { groupId: guard, start: 'parkingHot', padId: carrier });
    onDeck();
    box.does('move_objects', { refs: [{ kind: 'group', id: groupId }], byBearingDeg: 180, byDistanceM: 5000 });
    onDeck();
    box.does('set_start', { groupId: guard, start: 'air' });
    assert.equal(groupById(box.state, guard).route[0].altM, 60);
    assert.ok(distance(groupById(box.state, guard).route[0], groupOfUnit(box.state, carrier).units[0]) > 150);
  }
});
