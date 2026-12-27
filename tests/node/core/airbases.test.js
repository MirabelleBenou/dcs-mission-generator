import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../../src/core/checks.js';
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
