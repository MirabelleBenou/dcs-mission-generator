/** What a mission has too near to a power line, and how high a route passes one. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../../src/core/checks.js';
import { fitsAt } from '../../../src/core/landing.js';
import { LINE_M, crossingsOf, isNearLine, lowCrossings } from '../../../src/core/power-lines.js';
import { loadTables } from '../../../src/core/tables.js';
import { PowerLines } from '../../../src/terrain/power-lines.js';
import { inSteps } from '../../../src/terrain/steps.js';
import { handMadeTerrain, smallStore } from './helpers.js';

const tables = loadTables();
const bounds = { minX: -400000, maxX: 400000, minY: -400000, maxY: 400000 };
/** One line from north to south, 5 km east of the middle of the map. */
const powerLines = await inSteps(PowerLines.of([[[-60000, 5000], [60000, 5000]]], bounds));
const at = (x, y) => ({ x, y });
const air = (x, y, altM, altRef = 'AGL') => ({ x, y, altM, altRef, type: 'turningPoint' });
const over = (groundM) => ({ powerLines, altitudeM: () => groundM });

test('a leg is as low as the lower of its ends, above the ground of the line', () => {
  const heights = (terrain, ...route) => crossingsOf(terrain, route).map(({ from, to, heightM }) => [from, to, heightM]);
  assert.deepEqual(heights(over(0), air(0, 0, 100), air(0, 10000, 30)), [[0, 1, 30]]);
  assert.deepEqual(heights(over(400), air(0, 0, 450, 'MSL'), air(0, 10000, 500, 'MSL')), [[0, 1, 50]]);
  assert.deepEqual(heights(over(null), air(0, 0, 450, 'MSL'), air(0, 10000, 500, 'MSL')), [], 'nobody knows how high that is');
  assert.deepEqual(heights(over(0), air(0, 0, 100), air(0, 4000, 30)), [], 'it stops before the line');
  // on the ground at one end: an aircraft climbs as it leaves, and comes down as it arrives
  const base = { ...air(0, 0, 0), type: 'parkingCold', airbaseId: 7 };
  assert.deepEqual(heights(over(0), base, air(0, 10000, 100), { ...base, type: 'land' }), [[0, 1, 100], [1, 2, 100]]);
  assert.equal(lowCrossings(over(0), [air(0, 0, 100), air(0, 10000, LINE_M.crossM)]).length, 0);
  assert.equal(lowCrossings(over(0), [air(0, 0, 100), air(0, 10000, LINE_M.crossM - 1)]).length, 1);
});

test('where nobody knows the lines, nothing is near one and nothing is crossed', () => {
  for (const terrain of [null, {}, { powerLines: null }]) {
    assert.equal(isNearLine(terrain, at(0, 5000)), false);
    assert.deepEqual(crossingsOf(terrain, [air(0, 0, 10), air(0, 10000, 10)]), []);
  }
});

test('nobody lands within 150 m of a line', () => {
  const ground = { ground: () => 'free', slopeDeg: () => 3, roads: { nearest: () => null }, powerLines };
  assert.equal(fitsAt({ terrain: ground }, at(0, 5140), [], 45), false);
  assert.equal(fitsAt({ terrain: ground }, at(0, 5160), [], 45), true);
});

const USUAL = { side: 'blue', country: 'USA', type: 'UH-1H', count: 1, player: false };
const found = (store, terrain) => check(store.state, { terrain, tables }).find(({ code }) => code === 'POWER_LINES');

test('the check says what is too low, too near, or comes down there', async () => {
  const { store, does } = await smallStore(), small = handMadeTerrain(), terrain = { ...small, powerLines };
  const route = (altM) => [{ pos: at(0, 10000), altM, altRef: 'AGL' }];
  assert.equal(found(store, terrain), undefined, 'nothing there fears a line');
  const said = () => found(store, terrain).params.found.map(({ why, name }) => [why, name]);
  does('add_flight', { ...USUAL, name: 'High', start: 'air', pos: at(0, 0), route: route(100) });
  assert.equal(found(store, terrain).state, 'good');
  does('add_flight', { ...USUAL, name: 'Low', start: 'air', pos: at(0, 0), route: route(30) });
  assert.deepEqual(said(), [['low', 'Low']]);
  does('add_farp', { side: 'blue', country: 'USA', kind: 'singlePad', pos: at(20000, 5100) });
  assert.ok(said().some(([why]) => why === 'near'), JSON.stringify(said()));
  const { why, state } = found(store, small);
  assert.deepEqual([state, why], ['notLooked', 'noLines'], 'a map whose lines nobody knows is not said to be clear');
});
