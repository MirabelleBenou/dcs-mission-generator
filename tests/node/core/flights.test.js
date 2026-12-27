import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get, list } from '../../../src/core/lua.js';
import { airbaseSides, groupById } from '../../../src/core/views.js';
import { indexOf } from '../../../src/core/walk.js';
import { handMadeTerrain, smallStore } from './helpers.js';

const HINDS = { side: 'red', country: 'USSR', type: 'Mi-24P', count: 2, player: true, start: 'parkingCold', airbaseId: 14 };
const VIPER = { side: 'blue', country: 'USA', type: 'F-16C_50', count: 1, player: true, start: 'parkingCold', airbaseId: 16 };
const scene = () => smallStore({ terrain: handMadeTerrain() });
const tableOf = (state, id) => indexOf(state.docs.mission.root).groups.get(id).table;

test('a flight of players starts on free stands that fit, with all that DCS wants on them', async () => {
  const { store, does } = await scene();
  const { groupId, stands } = does('add_flight', { ...HINDS, route: [{ pos: { x: 0, y: 74000 } }] });
  const view = groupById(store.state, groupId),
    table = tableOf(store.state, groupId),
    [first, second] = list(get(table, 'units'));
  assert.deepEqual(stands, ['4', '5']);
  assert.deepEqual([view.players, view.category, view.route[0].type, view.route[0].airbaseId], [2, 'helicopter', 'parkingCold', 14]);
  assert.deepEqual(
    [get(first, 'parking'), get(first, 'parking_id'), get(second, 'parking'), get(second, 'parking_id')],
    ['1', '4', '2', '5'],
  );
  assert.deepEqual([view.x, view.y, view.route[0].x, view.units[0].y], [9000, 74100, 9000, 74100]);
  // as in the DCS editor, the heading is that of the first leg, and psi its opposite
  assert.ok(view.units.every((u) => Math.abs(u.headingDeg - 180.6) < 0.1));
  assert.equal(get(first, 'psi'), -get(first, 'heading'));
  assert.deepEqual([get(table, 'route', 'points', 1, 'ETA_locked'), get(table, 'route', 'points', 1, 'speed_locked')], [true, true]);
  assert.deepEqual([get(first, 'payload', 'fuel'), get(first, 'payload', 'flare'), get(first, 'skill')], [1701, 192, 'Client']);
});

test('a stand that is taken, too small or for another kind is never given', async () => {
  const { does } = await scene();
  // 7 and 8 are taken, 10 is too small, 11 is for helicopters: 9 and 12 are left
  assert.deepEqual(does('add_flight', { ...VIPER, count: 2, type: 'F-15C' }).stands, ['12', '15']);
});

test('an aircraft that is a static takes its stand', async () => {
  const { does, refuses } = await scene();
  does('add_static', { side: 'blue', country: 'USA', type: 'F-15C', pos: { x: 221570, y: -33262 } });
  refuses('add_flight', { ...VIPER, stands: ['12'] }, 'STAND_TAKEN');
  assert.deepEqual(does('add_flight', { ...VIPER, stands: ['15'] }).stands, ['15']);
});

test('a neutral airfield takes the side of the flight that starts there, and it is said', async () => {
  const { store, does } = await smallStore({
    terrain: { ...handMadeTerrain(), airfields: handMadeTerrain().airfields.map((a) => (a.id === 14 ? { ...a, id: 44 } : a)) },
  });
  assert.equal(airbaseSides(store.state)[44], 'neutrals');
  const { warnings } = does('add_flight', { ...HINDS, airbaseId: 44 });
  assert.deepEqual(
    warnings.map((w) => w.code),
    ['AIRBASE_JOINED_SIDE'],
  );
  assert.equal(airbaseSides(store.state)[44], 'red');
  assert.equal(get(store.state.docs.warehouses.root, 'airports', 44, 'coalition'), 'RED');
});

test('callsigns take the form of the country, and none is given twice', async () => {
  const { store, does } = await scene();
  const said = (id) => groupById(store.state, id).units.map((u) => u.callsign);
  assert.deepEqual(said(does('add_flight', HINDS).groupId), ['102', '103']);
  const flight = { ...VIPER, start: 'air', pos: { x: 0, y: 0 }, route: [{ pos: { x: 9000, y: 0 } }] };
  delete flight.airbaseId;
  const { groupId } = does('add_flight', { ...flight, count: 2 });
  assert.deepEqual(said(groupId), ['Enfield21', 'Enfield22']);
  assert.deepEqual(
    [1, 2, 3].map((k) => get(tableOf(store.state, groupId), 'units', 2, 'callsign', k)),
    [1, 2, 2],
  );
  assert.deepEqual(said(does('add_flight', { ...flight, callsign: 'Uzi3' }).groupId), ['Uzi31']);
  assert.equal(groupById(store.state, groupId).name, 'Enfield2');
});

test('a flight in the air has the height and the speed of its first leg, and its aircraft apart', async () => {
  const { store, does } = await scene();
  const input = {
    ...VIPER,
    count: 2,
    player: false,
    start: 'air',
    pos: { x: 0, y: 0 },
    route: [{ pos: { x: 0, y: 90000 }, altM: 7000, speedKmh: 720 }],
  };
  delete input.airbaseId;
  const { groupId, stands } = does('add_flight', input),
    view = groupById(store.state, groupId),
    [lead, wing] = view.units;
  assert.equal(stands, null);
  assert.deepEqual(
    [view.route[0].type, view.route[0].altM, Math.round(view.route[0].speedKmh), view.route[1].etaS],
    ['turningPoint', 7000, 720, 450],
  );
  assert.deepEqual([lead.headingDeg, lead.skill, view.players], [90, 'High', 0]);
  assert.equal(get(tableOf(store.state, groupId), 'units', 1, 'alt'), 7000);
  assert.ok(Math.hypot(lead.x - wing.x, lead.y - wing.y) > 40);
});

test('a flight can start from a runway, or from the ground at the heading it is given', async () => {
  const { store, does } = await scene();
  const { groupId } = does('add_flight', { ...VIPER, start: 'runway' });
  const runway = groupById(store.state, groupId);
  assert.deepEqual([runway.route[0].type, runway.x, runway.y], ['runway', 221470, -33250]);
  const input = { ...HINDS, start: 'groundHot', pos: { x: 5000, y: 5000 }, headingDeg: 45, route: [{ pos: { x: 5000, y: 9000 } }] };
  delete input.airbaseId;
  const added = does('add_flight', input),
    view = groupById(store.state, added.groupId);
  assert.deepEqual([view.route[0].type, view.units[0].headingDeg, view.units[1].headingDeg], ['groundHot', 45, 45]);
  assert.ok(Math.hypot(view.units[0].x - view.units[1].x, view.units[0].y - view.units[1].y) > 17.3, 'the rotors do not touch');
});

test('one more aircraft goes on the closest free stand, with the next callsign', async () => {
  const { store, does } = await scene();
  const { unitId } = does('add_unit', { groupId: 11 }),
    view = groupById(store.state, 11);
  assert.deepEqual(
    view.units.map((u) => [u.stand, u.callsign]),
    [
      ['10', 'Enfield11'],
      ['11', 'Enfield12'],
      ['12', 'Enfield13'],
    ],
  );
  assert.equal(view.units[2].id, unitId);
  assert.equal(view.units[2].livery, 'default');
});
