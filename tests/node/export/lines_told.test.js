/** What a briefing says of the power lines: beside the places where one lands, across the way, and where nobody knows them. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { executionLines } from '../../../src/export/briefing_flights.js';
import { linesToldOf } from '../../../src/export/lines_told.js';
import { wordsOf } from '../../../src/export/words.js';
import { PowerLines } from '../../../src/terrain/power-lines.js';
import { inSteps } from '../../../src/terrain/steps.js';

const bounds = { minX: -100000, maxX: 100000, minY: -100000, maxY: 100000 };
const linesAt = (heightM) => inSteps(PowerLines.of([[[-60000, 5000], [60000, 5000]], [[-60000, 9000], [60000, 9000]]], bounds, heightM));
const terrainOf = async (heightM) => ({ powerLines: await linesAt(heightM), altitudeM: () => 0 });
const point = (name, x, y, altM, more) => ({ name, x, y, altM, altRef: 'AGL', baseId: null, ...more });
const route = [point('BASE', 0, 0, 0, { baseId: 3 }), point('WP1', 0, 3000, 100), point('WP2', 0, 12000, 100),
  point('WP3', 30000, 12000, 600), point('WP4', 30000, 0, 600), point('BASE', 0, 0, 0, { baseId: 3 })];
const transport = { from: { x: 0, y: 3000 }, to: { x: 2000, y: 13000 } };

/** The line of the briefing alone, without the rest of the way. */
const said = (powerLines, lang, flights = []) => {
  const lines = executionLines({ flights, powerLines, team: null, wing: [], bases: [], objective: null }, wordsOf(lang));
  return lines.find(([key]) => key === 'execution.wires')?.[1] ?? null;
};

test('the lines beside the pick-up and the drop-off, and those that a low leg passes', async () => {
  const told = linesToldOf(await terrainOf(56), [{ route }], [transport]);
  assert.deepEqual(told.legs, [{ from: 'WP1', to: 'WP2', n: 2, distanceM: 2000 }], 'nobody looks for pylons at 600 m');
  assert.deepEqual(told.stops.map(({ stop, distanceM, towardsDeg }) => [stop, distanceM, towardsDeg]), [['pick', 2000, 90]],
    'a line four kilometres away is no matter of the drop-off');
  assert.equal(said(told, 'fr'), 'Lignes à haute tension (pylônes de 56 m)\u00a0: à 2 km à l’est de la prise\u00a0; '
    + '2 entre WP1 et WP2, la première à 2 km de WP1. Passez-les à 60 m du sol au moins.');
  assert.equal(said(told, 'en'), 'Power lines (pylons of 56 m): 2 km east of the pick-up; '
    + '2 between WP1 and WP2, the first 2 km from WP1. Cross them at least 60 m above the ground.');
});

test('a height that nobody measured on this map is said to be supposed', async () => {
  const told = linesToldOf(await terrainOf(), [{ route }], []);
  assert.match(said(told, 'fr'), /pylônes supposés de 56 m, comme en Syrie/);
  assert.match(said(told, 'en'), /supposed to be 56 m high, as in Syria/);
});

test('nothing is said of lines that are far, and it is said when nobody knows them', async () => {
  const far = [{ route: route.map((p) => ({ ...p, y: p.y - 60000 })) }];
  const told = linesToldOf(await terrainOf(56), far, []);
  assert.deepEqual([told.stops, told.legs, said(told, 'fr')], [[], [], null]);
  assert.equal(linesToldOf({ powerLines: null }, [{ route }], [transport]), null);
  assert.equal(linesToldOf(null, [{ route }], [transport]), null);
});
