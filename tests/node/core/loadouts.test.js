import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { get, keys, list, setIn, toJS } from '../../../src/core/lua.js';
import { openMiz } from '../../../src/core/miz.js';
import { assignment, defaultLoadout, loadoutsOf, requirePylons, stationsOf, takeOffMass, weaponInfo } from '../../../src/core/loadouts.js';
import { withRoot } from '../../../src/core/state.js';
import { createStore } from '../../../src/core/store.js';
import { indexOf } from '../../../src/core/walk.js';
import { OBJECTIVE_KINDS } from '../../../src/engine/kinds.js';
import { openTerrain } from '../../../src/terrain/terrain.js';
import { EVERYTHING, orderWith, play } from '../engine/mission_kit.js';
import { handMadeTerrain, smallStore, tables } from './helpers.js';

const HINDS = { side: 'red', country: 'USSR', type: 'Mi-24P', count: 2, player: true, start: 'parkingCold', airbaseId: 14 };
const IN_THE_AIR = {
  side: 'blue',
  country: 'USA',
  count: 1,
  player: false,
  start: 'air',
  pos: { x: 0, y: 0 },
  route: [{ pos: { x: 0, y: 90000 } }],
};
const scene = () => smallStore({ terrain: handMadeTerrain() });
const unitsOf = (state, id) => list(get(indexOf(state.docs.mission.root).groups.get(id).table, 'units'));
/** The pylons of a payload by station; a list whose keys are 1, 2, 3 would read as an array. */
const pylonsOf = (unit) => {
  const pylons = get(unit, 'payload', 'pylons');
  return Object.fromEntries(keys(pylons).map((station) => [station, toJS(get(pylons, station))]));
};
const payloadOf = (state, id) => ({ ...toJS(get(unitsOf(state, id)[0], 'payload')), pylons: pylonsOf(unitsOf(state, id)[0]) });
const types = Object.entries(tables.aircraft.types);
const every = Object.entries(tables.loadouts.types).flatMap(([type, some]) => some.map((loadout) => ({ type, loadout })));
/** What the crew would say of a loadout: its name in English. */
const inWords = (type, role, year) => defaultLoadout(tables, type, role, year)?.name.en;

test('every loadout of the table is one that the DCS editor takes, and that takes off', () => {
  for (const { type, loadout } of every) {
    const { id, pylons, fuelShare = 1 } = loadout;
    assert.doesNotThrow(() => requirePylons(tables, type, pylons), `${type}, ${id}`);
    if (tables.pylons.types[type].maxKg === undefined) continue; // two aircraft of 1943, which DCS does not weigh
    const mass = takeOffMass(tables, type, { pylons, fuelKg: tables.aircraft.types[type].fuelKg * fuelShare, gunPct: 100 });
    assert.ok(mass && mass.massKg <= mass.maxKg, `${type}, ${id}: ${JSON.stringify(mass)}`);
    assert.ok(fuelShare >= 0.5, `${type}, ${id}: it would not go far`);
  }
});

test('every loadout has a name in both languages, an id of its own, its roles, a first year and an origin', () => {
  for (const [type, some] of Object.entries(tables.loadouts.types))
    assert.equal(new Set(some.map(({ id }) => id)).size, some.length, `${type}: two loadouts with one id`);
  for (const { type, loadout } of every) {
    const { id, name, roles, from, origin } = loadout;
    assert.ok(name.fr && name.en && roles.length && Number.isInteger(from) && ['ours', 'mission'].includes(origin), `${type}, ${id}`);
  }
});

test('every aircraft that a player can fly has a loadout, or is known to carry no weapon', () => {
  const without = types.filter(([type, { task }]) => task && !loadoutsOf(tables, type).length && !tables.loadouts.unarmed.includes(type));
  assert.deepEqual(without, []);
  assert.deepEqual(
    tables.loadouts.unarmed.filter((type) => !Object.hasOwn(tables.aircraft.types, type) || loadoutsOf(tables, type).length),
    [],
  );
});

test('the weapons are those of the year', () => {
  assert.equal(inWords('Mi-24P', 'strike', 1978), '4 × 9M114 Shturm, 2 × S-5 pod');
  assert.equal(inWords('Mi-24P', 'strike', 1985), '4 × 9M114 Shturm, 2 × S-8 pod');
  assert.equal(inWords('Mi-24P', 'strike', 2005), '4 × 9M120 Ataka, 2 × S-8 pod');
  assert.equal(inWords('F-4E-45MC', 'cap', 1973), '4 × AIM-9J, 4 × AIM-7E-2, 2 × tank');
  assert.equal(inWords('F-4E-45MC', 'cap', 1990), '4 × AIM-9M, 4 × AIM-7M, 2 × tank');
  assert.equal(inWords('MiG-29A', 'cap', 1985), '4 × R-60M, 2 × R-27R, tank');
  assert.equal(inWords('Mi-24P', 'strike', 1950), inWords('Mi-24P', 'strike', 1976), 'the oldest, when none was there yet');
});

test('a role that is close gives its weapons; one that carries none gives none; what we do not know is null', () => {
  assert.equal(defaultLoadout(tables, 'F-16C_50', 'escort', 1985).id, 'cap-1984');
  assert.equal(defaultLoadout(tables, 'S-3B', 'cas', 1985).id, 'strike-1974');
  assert.deepEqual(defaultLoadout(tables, 'Mi-8MT', 'transport', 1985).pylons, {});
  assert.deepEqual(defaultLoadout(tables, 'E-3A', 'awacs', 1985).pylons, {});
  assert.equal(defaultLoadout(tables, 'F-15C', 'sead', 1985), null);
  assert.equal(defaultLoadout(tables, 'F-16C', 'cap', 1985), null);
});

test('an aircraft that cannot take a role takes its usual one, with the weapons of that one', () => {
  const given = (type, role, year = 1985, category = 'plane') => {
    const { loadout, ...rest } = assignment(tables, { category, type, role, year });
    return [rest.role, rest.task, loadout?.id ?? null];
  };
  assert.deepEqual(given('F-4E-45MC', 'strike'), ['strike', 'Ground Attack', 'strike-1977']);
  assert.deepEqual(given('F-15C', 'strike'), ['cap', 'CAP', 'cap-1983']);
  assert.deepEqual(given('F-14A-135-GR', 'strike'), ['intercept', 'Intercept', 'cap-1983'], 'no bombs under a Tomcat in 1985');
  assert.deepEqual(given('F-14A-135-GR', 'strike', 1995), ['strike', 'Ground Attack', 'strike-1992']);
  assert.deepEqual(given('F-100D', 'cap'), ['cap', 'CAP', 'cap-1956']);
  assert.deepEqual(given('KC-135', undefined), ['tanker', 'Refueling', 'none']);
  // the weapons of a close role that were there, before the missiles of a fighter
  assert.deepEqual(given('JF-17', 'strike', 2008), ['strike', 'Ground Attack', 'cas-2007']);
  assert.deepEqual(given('Mirage-F1CE', 'cas', 1977), ['cas', 'CAS', 'strike-1975']);
  assert.deepEqual(given('MiG-21Bis', 'cas', 1965), ['cas', 'CAS', 'strike-1962']);
  assert.deepEqual(given('Mi-8MT', 'strike', 1985, 'helicopter'), ['strike', 'CAS', 'strike-1984']);
  assert.deepEqual(given('Mi-8MT', undefined, 1985, 'helicopter'), ['transport', 'Transport', 'none']);
  assert.deepEqual(given('CH-47Fbl1', 'strike', 1985, 'helicopter'), ['transport', 'Transport', 'none']);
});

test('a new flight has the weapons, the task and the fuel of its role', async () => {
  const { store, does } = await scene();
  const { groupId, role, loadout, warnings } = does('add_flight', HINDS),
    { pylons, fuel, gun } = payloadOf(store.state, groupId),
    known = loadoutsOf(tables, 'Mi-24P').find(({ id }) => id === loadout);
  assert.deepEqual([role, warnings], ['strike', []]);
  assert.deepEqual(pylons, Object.fromEntries(Object.entries(known.pylons).map(([station, CLSID]) => [station, { CLSID }])));
  assert.deepEqual([fuel, gun], [Math.round(1701 * known.fuelShare * 10) / 10, 100]);
  const payloads = unitsOf(store.state, groupId).map((unit) => toJS(get(unit, 'payload')));
  assert.deepEqual(payloads[0], payloads[1]);
});

test('a flight for which we have no weapon says so, and so does a role that the type cannot have', async () => {
  const { does } = await scene();
  const codes = (input) =>
    does('add_flight', { ...IN_THE_AIR, ...input }).warnings.map(({ code, params }) => [code, params.type, params.role]);
  assert.deepEqual(codes({ country: 'USAF Aggressors', type: 'F-16C' }), [['NO_LOADOUT', 'F-16C', 'cap']]);
  assert.deepEqual(codes({ type: 'KC-135', role: 'cap' }), [['OTHER_ROLE', 'KC-135', 'tanker']]);
  assert.deepEqual(codes({ type: 'KC-135' }), []);
});

test('no aircraft leaves without fuel', () => {
  assert.deepEqual(
    types.filter(([, { fuelKg }]) => !(fuelKg > 0)).map(([type]) => type),
    [],
  );
});

test('another loadout takes the place of the first one, for the aircraft that are named and no other', async () => {
  const { store, does } = await scene();
  const { groupId, unitIds } = does('add_flight', HINDS),
    [first] = unitsOf(store.state, groupId);
  const { massKg, maxKg } = does('set_payload', { unitIds: [unitIds[1]], loadout: 'strike-1996', flare: 60 }),
    [still, second] = unitsOf(store.state, groupId);
  assert.equal(still, first);
  assert.equal(get(second, 'payload', 'pylons', 1, 'CLSID'), '{2x9M120_Ataka_V}');
  assert.equal(get(second, 'payload', 'flare'), 60);
  assert.ok(massKg > 11000 && massKg <= maxKg);
});

test('what is not given stays: the settings of a weapon that keeps its station, the fuel, the rounds', async () => {
  const { store } = await scene();
  const at = indexOf(store.state.docs.mission.root).groups.get(11),
    [clsid] = stationsOf(tables, 'F-16C_50')[0].weapons;
  const payload = [...at.path, 'units', 1, 'payload'],
    pylon = { CLSID: clsid, settings: { laser_code: 1511 } };
  const root = setIn(setIn(store.state.docs.mission.root, [...payload, 'pylons'], { 1: pylon }), [...payload, 'restricted'], { 2: {} });
  const mission = createStore(withRoot(store.state, 'mission', setIn(root, [...payload, 'fuel'], '3000')), { tables });
  const now = () => payloadOf(mission.state, 11);
  assert.ok(mission.run('set_payload', { unitIds: [111], gun: 50 }).ok);
  assert.deepEqual([now().pylons, now().fuel, now().gun, now().restricted], [{ 1: pylon }, '3000', 50, { 2: {} }]);
  assert.ok(mission.run('set_payload', { unitIds: [111], pylons: { 1: clsid, 9: clsid } }).ok);
  assert.deepEqual([now().pylons, now().fuel], [{ 1: pylon, 9: { CLSID: clsid } }, '3000']);
  assert.equal(now().restricted, undefined, 'the editor worked it out for the former weapons');
  const before = mission.state;
  assert.ok(mission.run('set_payload', { unitIds: [111], pylons: { 1: clsid, 9: clsid } }).ok);
  assert.equal(mission.state, before);
});

test('a take-off that is too heavy says how much fuel would do, and can be asked for all the same, as DCS allows', async () => {
  const { store, does, refuses } = await scene();
  const { groupId } = does('add_flight', HINDS),
    clsid = loadoutsOf(tables, 'Mi-24P').find(({ id }) => id === 'strike-1984').pylons[2],
    fourPods = { groupId, pylons: { 2: clsid, 3: clsid, 4: clsid, 5: clsid } };
  const { massKg, maxKg, fuelShare } = refuses('set_payload', { ...fourPods, fuelShare: 1 }, 'TOO_HEAVY');
  assert.ok(massKg > maxKg && fuelShare > 0.4 && fuelShare < 1);
  assert.deepEqual(does('set_payload', { ...fourPods, fuelShare }).warnings, []);
  const { warnings } = does('set_payload', { ...fourPods, fuelShare: 1, evenIfTooHeavy: true });
  assert.deepEqual(
    warnings.map(({ code }) => code),
    ['TOO_HEAVY'],
  );
  assert.equal(payloadOf(store.state, groupId).fuel, 1701);
});

test('in drawn missions nobody leaves without fuel, orders or weapons', async () => {
  const { file } = JSON.parse(fs.readFileSync('data/terrain/index.json', 'utf8')).Syria,
    terrain = await openTerrain(new Uint8Array(fs.readFileSync(`data/terrain/${file}`)));
  const FLIGHTS = [['Mi-24P'], ['F-4E-45MC', 'Mi-24P'], ['F-15C'], ['MiG-29A'], ['F-5E-3', 'UH-1H'], ['AJS37'], ['Su-25'], ['Mi-8MT']];
  let fighters = 0;
  for (let n = 0; n < 40; n++) {
    const flights = FLIGHTS[n % FLIGHTS.length].map((type) => ({ type, count: 2 }));
    const order = orderWith({
      seed: `armed ${n}`,
      side: n % 2 ? 'red' : 'blue',
      period: n % 3 ? 'coldWar' : 'modern',
      objective: { kind: OBJECTIVE_KINDS[n % OBJECTIVE_KINDS.length] },
      players: { flights },
      extras: EVERYTHING,
    });
    const { after } = play(order, terrain);
    for (const { table, category, id } of indexOf(after.docs.mission.root).all) {
      if (category !== 'plane' && category !== 'helicopter') continue;
      const units = list(get(table, 'units')),
        player = get(units[0], 'skill') === 'Client',
        name = `draw ${n}, ${get(units[0], 'type')}`;
      for (const unit of units) {
        assert.ok(get(unit, 'payload', 'fuel') > 0, `${name}: no fuel`);
        assert.ok(Object.keys(pylonsOf(unit)).length, `${name}: no weapon`);
      }
      if (player) continue;
      fighters += 1;
      const actions = list(get(table, 'route', 'points', 1, 'task', 'params', 'tasks'));
      assert.ok(get(table, 'task') === 'CAP' && get(actions[0], 'key') === 'CAP', `${name}, group ${id}: no orders`);
    }
  }
  assert.ok(fighters >= 20, `only ${fighters} flights of fighters were drawn`);
});

// ---------------------------------------------------------------- real missions

const folder = process.env.MG_PRIVATE_MISSIONS,
  skip = !folder && 'MG_PRIVATE_MISSIONS is not set';

test('the rules refuse nothing that is flown in real missions', { skip }, async (t) => {
  let aircraft = 0;
  for (const name of fs.readdirSync(folder).filter((file) => file.endsWith('.miz'))) {
    const state = await openMiz(new Uint8Array(fs.readFileSync(path.join(folder, name))));
    for (const { table, category } of indexOf(state.docs.mission.root).all) {
      if (category !== 'plane' && category !== 'helicopter') continue;
      for (const unit of list(get(table, 'units'))) {
        const pylons = Object.entries(pylonsOf(unit)).map(([station, { CLSID }]) => [station, CLSID]),
          type = get(unit, 'type');
        assert.ok(pylons.every(([, clsid]) => weaponInfo(tables, clsid)));
        assert.doesNotThrow(() => requirePylons(tables, type, Object.fromEntries(pylons)), type);
        aircraft += 1;
      }
    }
  }
  t.diagnostic(`${aircraft} aircraft`);
});

test('a loadout whose weapon DCS did not count aboard comes after any other of its year, and is still there to choose', () => {
  const sead = (year) => defaultLoadout(tables, 'F-4E-45MC', 'sead', year).id;
  assert.deepEqual([1970, 1972, 1985].map(sead), ['sead-1969', 'sead-1972', 'sead-1972']);
  const all = loadoutsOf(tables, 'F-4E-45MC').filter(({ roles }) => roles.includes('sead'));
  assert.deepEqual(all.map(({ notAboard }) => notAboard?.weapon), ['Shrike', undefined]);
  const types = { 'F-4E-45MC': all.toReversed().map((one) => ({ ...one, from: 1969 })) },
    only = { ...tables, loadouts: { ...tables.loadouts, types } };
  assert.equal(defaultLoadout(only, 'F-4E-45MC', 'sead', 1970).id, 'sead-1972', 'of two of the same year, the one that DCS carries');
});
