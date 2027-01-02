/** A group of ships keeps its formation when its route turns: around the first ship, by as much as the first leg does. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { distance, headingTo, normalDeg, offset } from '../../../src/core/geo.js';
import { mapUnits, saveGroup, findGroup } from '../../../src/core/edit.js';
import { headingFields } from '../../../src/core/route.js';
import { runOperation } from '../../../src/core/ops/registry.js';
import { rescueOf } from '../../../src/core/rescue.js';
import { groupById } from '../../../src/core/views.js';
import { handMadeTerrain, smallMission, tables } from './helpers.js';

const at = (x, y) => ({ x, y });
const terrain = handMadeTerrain();
/** Open sea, and places for the point 1: the coast of this land runs along x = -300000. */
const SEA = at(-340000, 0), NORTH = at(-320000, 0), EAST = at(-340000, 20000), WEST = at(-340000, -20000);
const FRIGATES = [{ type: 'PERRY', pos: SEA }, { type: 'PERRY', pos: offset(SEA, 0, 1500, 400) },
  { type: 'PERRY', pos: offset(SEA, 0, -900, -1200) }];

const near = (a, b, limit = 1) => assert.ok(distance(a, b) < limit, `${JSON.stringify(a)} is not at ${JSON.stringify(b)}`);
const ref = (id) => ({ kind: 'group', id });

/** A mission with a group of ships in it, and what runs an operation on it. */
async function fleet({ units = FRIGATES, route = [NORTH], pos = units[0].pos, headingDeg } = {}) {
  const box = { state: await smallMission() };
  box.does = (name, input) => {
    const result = runOperation({ state: box.state, terrain, tables }, name, input);
    box.state = result.state;
    return result;
  };
  box.refused = (name, input, code, params = {}) => {
    const before = box.state;
    assert.throws(() => runOperation({ state: before, terrain, tables }, name, input),
      (error) => error.code === code && Object.entries(params).every(([key, value]) => error.params[key] === value));
    assert.equal(box.state, before);
  };
  const made = box.does('add_ships', {
    side: 'blue', country: 'USA', pos, units, route: route.map((to) => ({ pos: to })), ...(headingDeg !== undefined && { headingDeg }),
  });
  box.id = made.groupId;
  box.unitIds = made.unitIds;
  box.ships = () => groupById(box.state, box.id).units;
  /** Headings as a file may have them, whatever the route says. */
  box.turnedInFile = (heading) => {
    const placement = findGroup(box.state, box.id);
    box.state = saveGroup(box.state, placement, mapUnits(placement.table, () => headingFields('ship', heading)));
  };
  /** The places of the ships as they are seen from the first one: metres, and degrees from its bow to starboard. */
  box.seen = () => {
    const [lead, ...others] = box.ships();
    return others.map((unit) => ({ metres: distance(lead, unit), deg: normalDeg(headingTo(lead, unit) - lead.headingDeg) }));
  };
  return box;
}

const sameFormation = (a, b) => a.forEach((one, i) => {
  assert.ok(Math.abs(one.metres - b[i].metres) < 1, `${one.metres} m, not ${b[i].metres}`);
  assert.ok(Math.abs(normalDeg(one.deg - b[i].deg + 180) - 180) < 0.1, `${one.deg} degrees, not ${b[i].deg}`);
});
/** Every ship went around the first place by this many degrees from where `was` has it, `lead` being where the first is now. */
function turnedBy(box, was, byDeg, lead = was[0]) {
  box.ships().forEach((unit, i) => {
    const expected = offset(lead, normalDeg(headingTo(was[0], was[i]) + byDeg), distance(was[0], was[i]));
    near(unit, i ? expected : lead);
  });
}
const stayed = (box, was) => box.ships().forEach((unit, i) => near(unit, was[i], 0.001));

test('the point 1 goes from north to east: the ships keep their distances and bearings, and come back to their places', async () => {
  const box = await fleet(), was = box.ships(), formation = box.seen();
  box.does('move_waypoint', { groupId: box.id, index: 1, to: EAST });
  turnedBy(box, was, 90);
  sameFormation(box.seen(), formation);
  const apart = (ships) => ships.flatMap((a, i) => ships.slice(i + 1).map((b) => distance(a, b)));
  apart(box.ships()).forEach((metres, i) => assert.ok(Math.abs(metres - apart(was)[i]) < 1));
  box.ships().forEach(({ headingDeg }) => assert.equal(Math.round(headingDeg), 90));
  box.does('move_waypoint', { groupId: box.id, index: 1, to: NORTH });
  box.ships().forEach((unit, i) => near(unit, was[i], 0.01));
});

const GESTURES = {
  'set_route': [90, (box) => box.does('set_route', { groupId: box.id, points: [{ pos: EAST }] })],
  'a point added after the start': [-90, (box) => box.does('add_waypoint', { groupId: box.id, point: { pos: WEST }, afterIndex: 0 })],
  'the point 1 taken away': [90, (box) => box.does('delete_waypoint', { groupId: box.id, index: 1 }), [NORTH, EAST]],
};
for (const [name, [byDeg, gesture, route = [NORTH]]] of Object.entries(GESTURES)) {
  test(`the ships turn: ${name}`, async () => {
    const box = await fleet({ route }), was = box.ships();
    const first = headingTo(was[0], route[0]);
    gesture(box);
    const now = groupById(box.state, box.id).route;
    assert.ok(Math.abs(normalDeg(headingTo(now[0], now[1]) - first - byDeg + 180) - 180) < 0.1, 'the leg turned as the test says');
    turnedBy(box, was, headingTo(now[0], now[1]) - first);
  });
}

test('the first point of a route turns the ships by what the first of them has to turn', async () => {
  const box = await fleet({ route: [], headingDeg: 30 }), was = box.ships();
  box.does('add_waypoint', { groupId: box.id, point: { pos: EAST } });
  turnedBy(box, was, 60);
  box.ships().forEach(({ headingDeg }) => assert.equal(Math.round(headingDeg), 90));
});

for (const how of ['keep', 'loop']) {
  test(`a group dragged while its route stays (${how}) turns around its first ship, where the hand left it`, async () => {
    const box = await fleet(), was = box.ships(), to = at(-330000, 10000);
    box.does('move_objects', { refs: [ref(box.id)], to, route: how });
    turnedBy(box, was, headingTo(to, NORTH), to);
  });
}

test('the start point that is moved takes the ships along, and they turn', async () => {
  const box = await fleet(), was = box.ships(), to = at(-340000, 10000);
  box.does('move_waypoint', { groupId: box.id, index: 0, to });
  turnedBy(box, was, headingTo(to, NORTH), to);
});

test('into the wind, the ships turn with their leg', async () => {
  const box = await fleet(), was = box.ships();
  const winds = [[0, 20], [2000, 25], [8000, 30]].map(([altM, speedKmh]) => ({ altM, fromDeg: 270, speedKmh }));
  box.does('set_weather', { mode: 'simple', sky: 'clear', winds });
  box.does('turn_into_wind', { groupId: box.id });
  const [, end] = groupById(box.state, box.id).route, byDeg = headingTo(was[0], end);
  assert.ok(Math.abs(byDeg - 270) < 1, `${byDeg}`);
  turnedBy(box, was, byDeg);
});

test('a file whose headings do not follow its route does not jump: the ships turn as much as the leg does', async () => {
  const box = await fleet();
  box.turnedInFile(200);
  const was = box.ships();
  box.does('move_waypoint', { groupId: box.id, index: 1, to: EAST });
  turnedBy(box, was, 90);
});

test('the speed, the name or the hour of a point turn nobody, and neither does a route that keeps its first leg', async () => {
  const box = await fleet({ route: [NORTH, EAST] }), was = box.ships();
  box.turnedInFile(200);
  box.does('set_waypoint', { groupId: box.id, index: 1, speedKmh: 20, name: 'North' });
  box.does('set_waypoint', { groupId: box.id, index: 0, speedKmh: 25 });
  box.does('move_waypoint', { groupId: box.id, index: 2, to: WEST });
  box.does('add_waypoint', { groupId: box.id, point: { pos: SEA } });
  stayed(box, was);
});

test('a group put with its route stands where it was asked, whatever its headings', async () => {
  const box = await fleet({ route: [EAST] });
  box.ships().forEach((unit, i) => near(unit, FRIGATES[i].pos, 0.001));
  const late = box.does('add_ships', {
    side: 'blue', country: 'USA', pos: at(-370000, 0), lateActivation: true, route: [{ pos: at(-370000, -20000) }],
    units: [{ type: 'PERRY', pos: at(-370000, 0) }, { type: 'PERRY', pos: at(-368000, 0) }],
  });
  near(groupById(box.state, late.groupId).units[1], at(-368000, 0), 0.001);
});

test('a ship moved alone moves alone, even the first one', async () => {
  for (const index of [0, 1]) {
    const box = await fleet(), was = box.ships(), to = offset(was[index], 90, 3000);
    box.does('move_objects', { refs: [{ kind: 'unit', id: box.unitIds[index] }], to });
    box.ships().forEach((unit, i) => near(unit, i === index ? to : was[i], 0.001));
  }
});

test('the first ship taken away, a copy, and a whole group that moves with its route leave the ships in their places', async () => {
  const box = await fleet(), was = box.ships();
  const { created: [copy] } = box.does('duplicate_objects', { refs: [ref(box.id)], to: at(-360000, 5000) });
  groupById(box.state, copy.id).units.forEach((unit, i) => near(unit, at(was[i].x - 20000, was[i].y + 5000), 0.001));
  box.does('move_objects', { refs: [ref(box.id)], byBearingDeg: 90, byDistanceM: 2000 });
  box.ships().forEach((unit, i) => near(unit, offset(was[i], 90, 2000), 0.001));
  box.does('delete_objects', { refs: [{ kind: 'unit', id: box.unitIds[0] }] });
  box.ships().forEach((unit, i) => near(unit, offset(was[i + 1], 90, 2000), 0.001));
});

test('rotate_objects turns the group and its route once, around the first ship', async () => {
  const box = await fleet(), was = box.ships();
  box.does('rotate_objects', { refs: [ref(box.id)], headingDeg: 90, route: 'turn' });
  turnedBy(box, was, 90);
  near(groupById(box.state, box.id).route[1], EAST);
});

// ---------------------------------------------------------------- the land

/** The escort is 1500 m to starboard of a lead that sails east, 1000 m off the coast: turned around, it would be on land. */
const COAST = [{ type: 'PERRY', pos: at(-301000, 0), name: 'Lead' }, { type: 'PERRY', pos: at(-302500, 0), name: 'Escort' }];
const COASTWISE = { units: COAST, route: [at(-301000, 20000)] };
const ASHORE = at(-301000, -20000);

test('a ship that the turn would put on land stops the whole of it, and is named', async () => {
  const gestures = [
    (box) => ['move_waypoint', { groupId: box.id, index: 1, to: ASHORE }],
    (box) => ['set_route', { groupId: box.id, points: [{ pos: ASHORE }] }],
    (box) => ['add_waypoint', { groupId: box.id, point: { pos: ASHORE }, afterIndex: 0 }],
    (box) => ['move_objects', { refs: [ref(box.id)], to: at(-301000, 30000), route: 'keep' }],
    (box) => ['rotate_objects', { refs: [ref(box.id)], byDeg: 180, route: 'turn' }],
  ];
  for (const gesture of gestures) {
    const box = await fleet(COASTWISE);
    box.refused(...gesture(box), 'BAD_GROUND', { why: 'swing', name: 'Escort', unitId: box.unitIds[1] });
  }
  const box = await fleet({ units: COAST, route: [], headingDeg: 90 });
  box.refused('rotate_objects', { refs: [ref(box.id)], byDeg: 180 }, 'BAD_GROUND', { why: 'swing', name: 'Escort' });
});

test('a ship that our data had on land already does not stop the turn', async () => {
  for (const gesture of ['move_waypoint', 'rotate_objects']) {
    const box = await fleet(COASTWISE);
    const placement = findGroup(box.state, box.id), ashore = at(-299000, 0);
    box.state = saveGroup(box.state, placement, mapUnits(placement.table, (unit, i) => (i ? ashore : null)));
    const was = box.ships();
    if (gesture === 'move_waypoint') box.does(gesture, { groupId: box.id, index: 1, to: ASHORE });
    else box.does(gesture, { refs: [ref(box.id)], byDeg: 180, route: 'turn' });
    turnedBy(box, was, 180);
  }
});

test('one ship turned in hand does not go on land', async () => {
  const box = await fleet({ units: [{ type: 'Stennis', pos: at(-300100, 0), name: 'Carrier' }], route: [], headingDeg: 90 });
  box.refused('rotate_objects', { refs: [{ kind: 'unit', id: box.unitIds[0] }], headingDeg: 0 }, 'BAD_GROUND',
    { why: 'swing', name: 'Carrier' });
});

// ---------------------------------------------------------------- what is aboard

test('the aircraft and the things of a deck, and the rescue helicopter, turn with their ship', async () => {
  const units = [{ type: 'PERRY', pos: SEA }, { type: 'Stennis', pos: offset(SEA, 0, -2000, 600) }];
  const box = await fleet({ units }), [, carrier] = box.unitIds;
  const home = { pos: SEA, type: 'land', padId: carrier };
  const { groupId: flight } = box.does('add_flight', {
    side: 'blue', country: 'USA', type: 'FA-18C_hornet', count: 2, player: true, start: 'parkingCold', padId: carrier,
    route: [{ pos: at(-330000, 30000) }, home],
  });
  const { groupId: tug } = box.does('add_static', { side: 'blue', country: 'USA', type: 'F-14B', onShip:
    { shipId: carrier, aheadM: 60, rightM: 20, turnDeg: 30 } });
  const { groupId: guard } = box.does('set_rescue', { unitId: carrier, on: true });
  assert.equal(rescueOf(box.state, carrier), guard);
  const station = () => distance(box.ships()[1], groupById(box.state, guard).route[0]);
  const was = box.ships(), astern = station();
  box.does('move_waypoint', { groupId: box.id, index: 1, to: EAST });
  turnedBy(box, was, 90);
  const [, ship] = box.ships(), { units: aircraft, route } = groupById(box.state, flight);
  [...aircraft, route[0], route.at(-1)].forEach((place) => near(place, ship));
  near(groupById(box.state, tug), offset(ship, 90, 60, 20));
  assert.equal(Math.round(groupById(box.state, tug).headingDeg), 120);
  assert.ok(Math.abs(station() - astern) < 1, `${station()} m, not ${astern}`);
  assert.ok(Math.abs(normalDeg(headingTo(ship, groupById(box.state, guard).route[0]) - 90) - 149) < 1);
});
