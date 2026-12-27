import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../../src/core/checks.js';
import { get, setIn, toJS } from '../../../src/core/lua.js';
import { withRoot } from '../../../src/core/state.js';
import { createStore } from '../../../src/core/store.js';
import { airbaseSides } from '../../../src/core/views.js';
import { changedLines, handMadeTerrain, smallStore, tables, textsOf, undoesAll } from './helpers.js';

const terrain = handMadeTerrain();
const VIPER = { side: 'blue', country: 'USA', type: 'UH-1H', count: 1, player: true, start: 'parkingCold', airbaseId: 14 };
const notFriendly = (state) => check(state, { terrain, tables }).find((c) => c.code === 'AIRBASE_NOT_FRIENDLY');

test('set_airbase changes the side of an airfield, in the words of DCS, and nothing else in the file', async () => {
  const { store, does } = await smallStore(),
    before = textsOf(store.state);
  const { side, changed, warnings } = does('set_airbase', { airbaseId: 44, side: 'red' });
  assert.deepEqual([side, changed, warnings], ['red', [{ kind: 'airbase', id: 44 }], []]);
  assert.equal(airbaseSides(store.state)[44], 'red');
  const after = textsOf(store.state);
  assert.deepEqual(changedLines(before.warehouses, after.warehouses), {
    gone: ['["coalition"] = "NEUTRAL",'],
    come: ['["coalition"] = "RED",'],
  });
  assert.equal(after.mission, before.mission);
  does('set_airbase', { airbaseId: 44, side: 'neutrals' });
  assert.equal(textsOf(store.state).warehouses, before.warehouses);
  const { state } = store;
  does('set_airbase', { airbaseId: 44, side: 'neutrals' });
  assert.equal(store.state, state);
  undoesAll(store, before);
});

test('a flight can start from an airfield that was given to its side, and says when it takes a neutral one', async () => {
  const { does, refuses } = await smallStore({ terrain });
  refuses('add_flight', VIPER, 'AIRBASE_NOT_FRIENDLY');
  does('set_airbase', { airbaseId: 14, side: 'blue' });
  assert.deepEqual(does('add_flight', VIPER).warnings, []);
  const other = await smallStore({ terrain });
  other.does('set_airbase', { airbaseId: 14, side: 'neutrals' });
  assert.deepEqual(
    other.does('add_flight', VIPER).warnings.map((w) => w.code),
    ['AIRBASE_JOINED_SIDE'],
  );
});

test('an airfield that is taken from under a flight is said, then found by the checks, even for a flight of the file', async () => {
  const { store, does } = await smallStore({ terrain });
  const { warnings } = does('set_airbase', { airbaseId: 16, side: 'red' }),
    refs = [{ kind: 'group', id: 11 }];
  assert.deepEqual(warnings, [{ code: 'AIRBASE_NOT_FRIENDLY', params: { airbaseId: 16, side: 'red' }, refs }]);
  assert.deepEqual([notFriendly(store.state).severity, notFriendly(store.state).refs], ['blocking', refs]);
  does('set_airbase', { airbaseId: 16, side: 'blue' });
  assert.equal(notFriendly(store.state).ok, true);
});

test('a mission without its file of stocks has no airfield to give', async () => {
  const { refuses } = await smallStore({ changes: { warehouses: null } });
  refuses('set_airbase', { airbaseId: 16, side: 'red' }, 'NOT_FOUND');
});

// ---------------------------------------------------------------- how many there are

const stockOf = (state, part, id) => toJS(get(state.docs.warehouses.root, part, id));

test('the aircraft of a stock are counted: every type is written, for the DCS editor puts a hundred of what is left out', async () => {
  const { store, does } = await smallStore(),
    before = textsOf(store.state);
  const { stock, changed } = does('set_airbase', {
    airbaseId: 16,
    amounts: { aircraft: { 'Mi-24P': 4, 'F-16C_50': 2 }, otherAircraft: 0 },
  });
  assert.deepEqual(changed, [{ kind: 'airbase', id: 16 }]);
  assert.deepEqual([stock.unlimited, stock.amounts], [false, { aircraft: { 'Mi-24P': 4, 'F-16C_50': 2 }, weapons: null, fuelT: null }]);
  const { unlimitedAircrafts, unlimitedMunitions, unlimitedFuel, aircrafts } = stockOf(store.state, 'airports', 16);
  assert.deepEqual([unlimitedAircrafts, unlimitedMunitions, unlimitedFuel], [false, true, true]);
  const { helicopters, planes } = tables.dynamicSpawn;
  assert.deepEqual(
    [aircrafts.helicopters, aircrafts.planes].map((types) => Object.keys(types).length),
    [Object.keys(helicopters).length, Object.keys(planes).length],
  );
  assert.deepEqual(aircrafts.helicopters['Mi-24P'], { initialAmount: 4, wsType: helicopters['Mi-24P'], unlimited: false });
  assert.equal(aircrafts.planes['F-15C'].initialAmount, 0);
  // the others stay as they were
  does('set_airbase', { airbaseId: 16, amounts: { aircraft: { 'F-15C': 6 } } });
  assert.deepEqual(does('set_airbase', { airbaseId: 16 }).stock.amounts.aircraft, { 'Mi-24P': 4, 'F-15C': 6, 'F-16C_50': 2 });
  undoesAll(store, before);
});

test('the fuel of a pad is in tons, and what is not said stays; without a limit again, nothing is counted', async () => {
  const { store, does, refuses } = await smallStore();
  const { stock } = does('set_airbase', { padId: 81, amounts: { fuelT: { jet: 16, diesel: 0 } } });
  assert.deepEqual(stock.amounts, { aircraft: null, weapons: null, fuelT: { jet: 16, gasoline: 100, methanol: 100, diesel: 0 } });
  const { jet_fuel, diesel, unlimitedFuel } = stockOf(store.state, 'warehouses', 81);
  assert.deepEqual([jet_fuel.InitFuel, diesel.InitFuel, unlimitedFuel], [16, 0, false]);
  assert.deepEqual(does('set_airbase', { padId: 81, unlimited: true }).stock.amounts, { aircraft: null, weapons: null, fuelT: null });
  assert.equal(refuses('set_airbase', { padId: 81, unlimited: true, amounts: { fuelT: { jet: 1 } } }, 'BAD_VALUE').field, 'amounts');
  refuses('set_airbase', { padId: 81, amounts: { fuelT: { water: 1 } } }, 'UNKNOWN_FIELD');
  refuses('set_airbase', { padId: 81, amounts: { aircraft: { 'Mi-24P': -1 } } }, 'BAD_VALUE');
});

test('where the DCS editor listed the weapons, there are as many as one says of each', async () => {
  const { does, store } = await smallStore();
  const weapons = [1, 2].map((n) => ({ initialAmount: 100, wsType: { 1: 4, 2: 4, 3: 7, 4: n } }));
  const { warehouses } = store.state.docs,
    root = setIn(warehouses.root, ['airports', 16, 'weapons'], weapons);
  const listed = createStore(withRoot(store.state, 'warehouses', root), { terrain, tables });
  const { ok, stock } = listed.run('set_airbase', { airbaseId: 16, amounts: { weapons: 12 } });
  assert.deepEqual([ok, stock.amounts.weapons], [true, { kinds: 2, least: 12, most: 12 }]);
  assert.deepEqual(
    stockOf(listed.state, 'airports', 16).weapons.map(({ initialAmount, wsType }) => [initialAmount, wsType[3]]),
    [
      [12, 1],
      [12, 2],
    ],
  );
  assert.equal(does('set_airbase', { airbaseId: 16 }).stock.unlimited, true);
});
