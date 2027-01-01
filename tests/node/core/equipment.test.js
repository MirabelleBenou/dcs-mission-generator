/** Radios, settings, liveries, pads and stocks: in the form of the DCS editor, and nothing else touched. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get, list, setIn, toJS } from '../../../src/core/lua.js';
import { withRoot } from '../../../src/core/state.js';
import { radiosOf, settingsOf } from '../../../src/core/equipment.js';
import { defaultLivery, liveriesOf } from '../../../src/core/liveries.js';
import { groupById } from '../../../src/core/views.js';
import { indexOf } from '../../../src/core/walk.js';
import { trucksFor } from '../../../src/core/pad-trucks.js';
import { changedLines, handMadeTerrain, smallStore, tables, textsOf, undoesAll } from './helpers.js';

const at = (x, y) => ({ x, y });
const FARP = { side: 'red', country: 'USSR', pos: at(1000, 2000), kind: 'singlePad' };
const HIND = { side: 'red', country: 'USSR', type: 'Mi-24P', count: 2, player: true, start: 'groundCold', pos: at(1000, 2000) };
const unitOf = (state, id) =>
  toJS(list(get(indexOf(state.docs.mission.root).units.get(id).table, 'units')).find((unit) => get(unit, 'unitId') === id));
const stock = (state, family, id) => toJS(get(state.docs.warehouses.root, family, id));

test('a channel changes, and nothing else in the file', async () => {
  const { store, does } = await smallStore();
  const { unitIds } = does('add_flight', HIND),
    before = textsOf(store.state);
  does('set_radio', { unitIds: [unitIds[1]], radio: 1, channels: [{ channel: 3, mhz: 124.5 }] });
  assert.deepEqual(changedLines(before.mission, textsOf(store.state).mission), { gone: ['[3] = 136,'], come: ['[3] = 124.5,'] });
  does('set_radio', { unitIds, radio: 2, channels: [{ channel: 10, mhz: 42, modulation: 'FM', name: 'Tower' }] });
  const { channels, modulations, channelsNames } = unitOf(store.state, unitIds[0]).Radio[1];
  assert.deepEqual([channels[9], modulations, channelsNames, channels[0]], [42, { 10: 1 }, { 10: 'Tower' }, 21.5]);
});

test('an aircraft whose file has no radio gets those of its type first', async () => {
  const { store, does } = await smallStore();
  assert.equal(unitOf(store.state, 111).Radio, undefined);
  does('set_radio', { unitIds: [111], radio: 2, channels: [{ channel: 2, mhz: 131 }] });
  const radio = unitOf(store.state, 111).Radio;
  assert.deepEqual(Object.keys(radio[0]).sort(), ['channels', 'channelsNames', 'modulations']);
  assert.deepEqual([radio[1].channels.length, radio[1].channels[1]], [20, 131]);
});

test('the radios are those of a player: the DCS editor takes them from the others', async () => {
  const { store, does } = await smallStore();
  const { unitIds, groupId } = does('add_flight', { ...HIND, player: false }),
    radio = (id) => unitOf(store.state, id).Radio;
  assert.equal(radio(unitIds[0]), undefined);
  does('set_unit', { unitId: unitIds[0], skill: 'Client' });
  assert.deepEqual(radio(unitIds[0])[0].channels.slice(0, 2), [251, 135], 'the first one follows the frequency of the flight');
  does('set_radio', { unitIds: [unitIds[0]], radio: 1, channels: [{ channel: 1, mhz: 124 }] });
  does('set_unit', { unitId: unitIds[0], skill: 'Player' });
  assert.equal(radio(unitIds[0])[0].channels[0], 124, 'from one player to the other, they stay');
  const { unitId } = does('add_unit', { groupId, skill: 'Client' });
  assert.equal(radio(unitId).length, 2);
  does('set_unit', { unitId: unitIds[0], skill: 'High' });
  assert.equal(radio(unitIds[0]), undefined);
});

test('the refusals say what the radio has', async () => {
  const { refuses } = await smallStore();
  const set = (radio, channel, mhz) => ({ unitIds: [111], radio, channels: [{ channel, mhz }] });
  assert.deepEqual(refuses('set_radio', set(1, 1, 131), 'BAD_FREQUENCY').bandsMhz, [[225, 399.975]]);
  assert.deepEqual(refuses('set_radio', set(3, 1, 300), 'NO_SUCH_RADIO').radios, [1, 2]);
  assert.deepEqual(refuses('set_radio', set(1, 21, 300), 'BAD_VALUE'), { field: 'channels[0].channel', minimum: 1, maximum: 20 });
});

test('a setting of the type: the others stay, or are the usual ones when the file has none', async () => {
  const { store, does, refuses } = await smallStore();
  const { unitIds } = does('add_flight', HIND);
  does('set_aircraft_options', { unitIds, options: { ExhaustScreen: false, GunnersAISkill: 60 } });
  const has = unitOf(store.state, unitIds[1]).AddPropAircraft;
  assert.deepEqual(has, { ...tables.aircraft.types['Mi-24P'].properties, ExhaustScreen: false, GunnersAISkill: 60 });
  does('set_aircraft_options', { unitIds: [111], options: { LAU3ROF: 1 } });
  assert.deepEqual(Object.keys(unitOf(store.state, 111).AddPropAircraft).sort(), ['HelmetMountedDevice', 'LAU3ROF']);
  const refused = (options, code) => refuses('set_aircraft_options', { unitIds, options }, code);
  // one that our tables do not know, and that the aircraft of the file has
  const at111 = ['coalition', 'blue', 'country', 1, 'plane', 'group', 1, 'units', 1, 'AddPropAircraft'],
    strange = await smallStore(),
    { state } = strange.store;
  strange.store.replace(withRoot(state, 'mission', setIn(state.docs.mission.root, at111, { LaserCode1: 8 })), 'x');
  strange.does('set_aircraft_options', { unitIds: [111], options: { LaserCode1: 7 } });
  assert.deepEqual(unitOf(strange.store.state, 111).AddPropAircraft, { LaserCode1: 7 });
  strange.refuses('set_aircraft_options', { unitIds: [111], options: { LaserCode1: 'x' } }, 'BAD_VALUE');
  assert.ok(refused({ LAU3ROF: 1 }, 'UNKNOWN_OPTION').options.includes('ExhaustScreen'));
  assert.deepEqual(refused({ ExhaustScreen: 1 }, 'BAD_VALUE'), { field: 'options.ExhaustScreen', type: 'boolean' });
  assert.deepEqual(refused({ GunnersAISkill: 60.5 }, 'BAD_VALUE').type, 'integer');
  const { unitIds: bf } = does('add_flight', { ...HIND, country: 'Third Reich', type: 'Bf-109K-4', count: 1 });
  assert.deepEqual(refuses('set_aircraft_options', { unitIds: bf, options: { MW50TankContents: 7 } }, 'BAD_VALUE').allowed, [0, 1, 2]);
});

test('list_equipment says what a type can be given, the liveries of its country first', async () => {
  const { does } = await smallStore();
  const items = (type, what, more) => does('list_equipment', { type, what, ...more }).items;
  const [first] = items('Mi-24P', 'liveries', { country: 'GDR' });
  assert.deepEqual([first.id, first.countries.includes('GDR')], ['GDR Mi-24P', true]);
  assert.deepEqual(
    items('Mi-24P', 'radios').map(({ radio, first: one, bandsMhz }) => [radio, one, bandsMhz]),
    [
      [1, 0, [[100, 399.9]]],
      [2, 0, [[20, 59.9]]],
    ],
  );
  assert.deepEqual(items('Bf-109K-4', 'options').find(({ kind }) => kind === 'list').values[1], { value: 1, name: 'MW-50 Mix' });
  assert.ok(items('F-16C_50', 'payloads', { task: 'SEAD' }).every(({ roles }) => roles.includes('sead')));
  assert.ok(items('F-16C_50', 'weapons').length > 5);
  assert.deepEqual(items('A-10C_2', 'tasks')[0], { task: 'CAS', role: 'cas' });
  assert.deepEqual([items('T-55', 'radios'), items('T-55', 'tasks')], [[], []]);
});

test('every type that a player can fly has its radios, its settings and its liveries in the tables', () => {
  for (const [type, { task, radios, properties }] of Object.entries(tables.aircraft.types)) {
    if (!task) continue;
    assert.equal(radiosOf(tables, type).length, Object.keys(radios).length, type);
    assert.equal(settingsOf(tables, type).length, Object.keys(properties).length, type);
    for (const { usual, values } of settingsOf(tables, type)) assert.ok(!values || values.some(({ value }) => value === usual), type);
  }
  const without = Object.keys(tables.aircraft.types).filter((type) => tables.aircraft.types[type].task && !liveriesOf(tables, type).length);
  assert.deepEqual(without, ['P-47D-30bl1', 'P-47D-40', 'P-51D-30-NA']);
});

test('an aircraft leaves in the colours of its country, or in those of its side, unless somebody chose', async () => {
  const { store, does } = await smallStore();
  const worn = (input) => {
    const { unitIds } = does('add_flight', { ...HIND, player: false, ...input });
    return unitOf(store.state, unitIds[0]).livery_id;
  };
  assert.equal(worn({}), 'AF USSR');
  assert.equal(worn({ country: 'Syria' }), 'SyAAF');
  // a blue Mi-24P used to become an Azerbaijani one when the DCS editor saved the mission
  assert.equal(worn({ side: 'blue', country: 'CJTF Blue' }), 'Polish 49PSB');
  assert.equal(worn({ side: 'blue', country: 'CJTF Blue', livery: 'United Nations' }), 'United Nations');
  assert.equal(worn({ livery: '' }), undefined, 'the plain colours of DCS');
  const { unitIds, groupId } = does('add_flight', { ...HIND, player: false, count: 1, type: 'MiG-21Bis' });
  assert.equal(unitOf(store.state, unitIds[0]).livery_id, 'VVS - 115 GvIAP');
  does('set_unit', { unitId: unitIds[0], type: 'MiG-29A' });
  assert.equal(unitOf(store.state, unitIds[0]).livery_id, 'Air Force Standard');
  does('change_side', { groupId, country: 'Syria' });
  assert.equal(unitOf(store.state, unitIds[0]).livery_id, 'SyAAF');
  does('set_unit', { unitId: unitIds[0], livery: 'IRIAF Blue-Grey' });
  does('change_side', { groupId, country: 'USSR' });
  assert.equal(unitOf(store.state, unitIds[0]).livery_id, 'IRIAF Blue-Grey');
  const parked = { side: 'red', country: 'USSR', pos: { x: 40000, y: 0 } };
  const [aircraft, building] = ['Mi-24P', 'Warehouse'].map((type) => does('add_static', { ...parked, type }).unitId);
  assert.deepEqual(
    [aircraft, building].map((id) => unitOf(store.state, id).livery_id),
    ['AF USSR', undefined],
  );
});

test('every default livery is in the list of its type, for a country that we know', () => {
  const { types, defaults, countries } = tables.liveries;
  for (const [type, own] of Object.entries(defaults)) {
    for (const [code, place] of Object.entries(own)) assert.ok(types[type][place] && (code === '*' || countries[code]), `${type} ${code}`);
  }
  const flying = Object.keys(tables.aircraft.types).filter((type) => types[type]);
  for (const type of flying) {
    for (const side of ['blue', 'red']) assert.ok(defaultLivery(tables, type, { country: 'Insurgents', side }), type);
  }
});

test('a livery that DCS does not bring is said, and written: the player may have it', async () => {
  const { store, does } = await smallStore();
  const set = (livery) => does('set_unit', { unitId: 111, livery }).warnings.map(({ code }) => code);
  assert.deepEqual([set('of our own'), set('default'), set('')], [['LIVERY_UNKNOWN'], [], []]);
  const { unitIds, warnings } = does('add_flight', { ...HIND, livery: 'AF USSR' });
  assert.deepEqual([unitOf(store.state, unitIds[0]).livery_id, warnings], ['AF USSR', []]);
});

test('a pad comes with its radio, its stock, and trucks close enough to serve it', async () => {
  const { store, does } = await smallStore({ terrain: handMadeTerrain() }),
    before = textsOf(store.state);
  const { groupId, unitId, serviceGroupId, warnings } = does('add_farp', { ...FARP, callsign: 'Moscow', frequencyMhz: 129.5 });
  const pad = unitOf(store.state, unitId);
  assert.deepEqual([pad.type, pad.shape_name, pad.category], ['FARP_SINGLE_01', 'FARP_SINGLE_01', 'Heliports']);
  assert.deepEqual([pad.heliport_callsign_id, pad.heliport_frequency, pad.heliport_modulation], [4, '129.5', 0]);
  assert.equal(stock(store.state, 'warehouses', unitId).coalition, 'red');
  const trucks = groupById(store.state, serviceGroupId);
  assert.deepEqual(
    trucks.units.map(({ type }) => type),
    ['ATMZ-5', 'Ural-375', 'ZiL-131 APA-80', 'SKP-11'],
  );
  assert.ok(trucks.units.every(({ x, y }) => Math.hypot(x - 1000, y - 2000) < 150 && Math.hypot(x - 1000, y - 2000) > 60));
  assert.deepEqual([trucks.meta.set, warnings], [groupId, []]);
  undoesAll(store, before);
});

test('a country without the trucks says so; the trucks go where the ground takes them', async () => {
  const { store, does, refuses } = await smallStore({ terrain: handMadeTerrain() });
  const { warnings, serviceGroupId } = does('add_farp', { ...FARP, side: 'blue', country: 'Nigeria' });
  assert.deepEqual(
    warnings.map(({ code, params }) => [code, params.missing]),
    [['SERVICE_MISSING', ['ammunition', 'command']]],
  );
  assert.ok(serviceGroupId === null || serviceGroupId > 0);
  // the wood is north of here: they stand on another side
  const { serviceGroupId: trucks } = does('add_farp', { ...FARP, pos: at(-26060, 62000), headingDeg: 180, evenIfEnemyNear: true });
  assert.ok(groupById(store.state, trucks).units.every(({ x }) => x < -26000));
  assert.deepEqual(refuses('add_farp', { ...FARP, pos: at(30000, -21500) }, 'ENEMY_TOO_CLOSE').groupId, 7);
  does('add_farp', { ...FARP, pos: at(30000, -21500), evenIfEnemyNear: true });
});

const UNCOUNTED = { aircraft: null, weapons: null, fuelT: null };

test('an airfield open to those who come during the game has the list of the aircraft, as real missions do', async () => {
  const { store, does } = await smallStore(),
    before = textsOf(store.state);
  const { stock: now, side } = does('set_airbase', { airbaseId: 16, dynamicSpawn: true, hotStart: true });
  assert.deepEqual([side, now], ['blue', { dynamicSpawn: true, hotStart: true, unlimited: true, amounts: UNCOUNTED }]);
  const { aircrafts, dynamicSpawn, allowHotStart } = stock(store.state, 'airports', 16);
  assert.deepEqual([dynamicSpawn, allowHotStart, Object.keys(aircrafts)], [true, true, ['helicopters', 'planes']]);
  assert.deepEqual(aircrafts.helicopters['Mi-24P'], { initialAmount: 100, wsType: [1, 2, 6, 296], unlimited: false });
  does('set_airbase', { airbaseId: 16, dynamicSpawn: false, hotStart: false });
  assert.deepEqual(textsOf(store.state).warehouses, before.warehouses);
  // a pad too, by the id of its unit; a list that is there stays as it is
  does('set_airbase', { padId: 81, dynamicSpawn: true });
  assert.deepEqual(stock(store.state, 'warehouses', 81).aircrafts.helicopters, { 'Mi-8MT': { initialAmount: 100, linkDynTempl: 14 } });
  undoesAll(store, before);
});

test('the trucks of a pad are chosen by what they bring, before or after they are there', async () => {
  const { store, does } = await smallStore({ terrain: handMadeTerrain() });
  const typesOf = (id) => groupById(store.state, id).units.map(({ type }) => type);
  const { serviceGroupId } = does('add_farp', { ...FARP, trucks: { fuel: 'ATZ-10', power: null } });
  assert.deepEqual(typesOf(serviceGroupId), ['ATZ-10', 'Ural-375', 'SKP-11']);
  const { groupId } = does('add_farp', { ...FARP, pos: at(1000, 30000), services: false });
  const { serviceGroupId: trucks } = does('set_pad_trucks', { groupId, trucks: { ammunition: 'Ural-4320T' } });
  assert.deepEqual(typesOf(trucks), ['Ural-4320T']);
  does('set_pad_trucks', { groupId, trucks: { ammunition: 'Ural-375', fuel: 'ATMZ-5' } });
  assert.deepEqual(typesOf(trucks), ['Ural-375', 'ATMZ-5']);
  const pad = groupById(store.state, groupId).units[0];
  assert.ok(groupById(store.state, trucks).units.every(({ x, y }) => Math.hypot(x - pad.x, y - pad.y) < 150));
  // the last one that goes takes its group with it
  const { serviceGroupId: none } = does('set_pad_trucks', { groupId, trucks: { ammunition: null, fuel: null } });
  assert.deepEqual([none, groupById(store.state, trucks) ?? null], [null, null]);
});

test('the trucks of a year: those that came since are apart, with their year; a year of the model ends nothing', () => {
  const { usual, others } = trucksFor(tables, 'fuel', 'CJTF Blue', 1980);
  assert.deepEqual([usual, others], [['ATMZ-5', 'ATZ-10', 'r11_volvo_drivable'],
    [{ type: 'M978 HEMTT Tanker', why: 'since', year: 1982 }]]);
  assert.ok(trucksFor(tables, 'ammunition', 'CJTF Blue', 1986).usual.includes('Ural-375'));
});
