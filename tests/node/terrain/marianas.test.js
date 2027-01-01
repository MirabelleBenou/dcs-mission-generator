/** The Marianas, today and in 1944: islands in a wide sea, a jungle whose clearings count, and a relief that is that of the real world. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { distance } from '../../../src/core/geo.js';
import { loadTables } from '../../../src/core/tables.js';
import { fromLatLon } from '../../../src/export/projection.js';
import { openTerrain } from '../../../src/terrain/terrain.js';
import { bytesOf } from './helpers.js';

const index = JSON.parse(new TextDecoder().decode(bytesOf('data/terrain/index.json'))), tables = loadTables();
const open = (theatre) => openTerrain(bytesOf(`data/terrain/${index[theatre].file}`), tables);
const today = await open('MarianaIslands'), then = await open('MarianaIslandsWWII');
const named = (terrain, name) => terrain.airfields.find((airfield) => airfield.name === name);
const stands = (terrain) => terrain.airfields.flatMap((airfield) => airfield.stands);
const at = (lat, lon) => fromLatLon('MarianaIslands', { lat, lon });

test('they have the airfields and the stands of the game, and the runways that their tiles show', () => {
  assert.deepEqual([today.airfields.length, stands(today).length, then.airfields.length, stands(then).length], [8, 264, 11, 512]);
  assert.ok(distance(named(today, 'Andersen AFB'), at(13.5839, 144.9244)) < 1500);
  const without = (terrain) => terrain.airfields.filter(({ runways }) => !runways.length).map(({ name }) => name);
  assert.deepEqual([without(today), without(then)], [['Pagan Airstrip', 'North West Field'], ['Pagan']]);
  for (const { name, runways } of [...today.airfields, ...then.airfields]) for (const { ends, headingDeg, lengthM } of runways) {
    const off = Math.abs((headingDeg - 10 * parseInt(ends[0], 10) + 540) % 360 - 180);
    assert.ok(off <= 12 && lengthM >= 900 && lengthM <= 4100, `${name} ${ends}: ${headingDeg}, ${lengthM}`);
  }
});

test('the sea goes from an island to the next, and is flat', () => {
  for (const terrain of [today, then]) for (const place of [at(13.8, 145), at(14.6, 145.4), at(16.5, 145.9), at(13.6, 144)]) {
    assert.deepEqual([terrain.ground(place), terrain.slopeDeg(place), terrain.altitudeM(place)], ['water', terrain.slopeStepsDeg[0], 0]);
  }
});

test('the clearings of a jungle are seen: a cell of the ground is 25 m wide there', () => {
  const wide = (terrain, { x, y }) => {
    const said = terrain.ground({ x, y });
    let metres = 0;
    while (terrain.ground({ x, y: y + metres }) === said && metres < 500) metres += 5;
    return metres;
  };
  const narrow = today.islands.middles.filter((p) => today.ground(p) === 'free' && wide(today, p) < 60).length;
  assert.ok(narrow > 50, `${narrow} clearings less than 60 m from their edge`);
});

test('a map of islands says where its land is; a map that is half land does not', async () => {
  for (const terrain of [today, then]) {
    const { sideM, middles } = terrain.islands, { minX, maxX, minY, maxY } = terrain.bounds;
    const km2 = middles.length * sideM ** 2 / 1e6;
    assert.ok(km2 > 900 && km2 < 1500 && km2 < 0.01 * (maxX - minX) * (maxY - minY) / 1e6, `${km2} km2`);
    assert.ok(terrain.airfields.every((a) => middles.some((p) => distance(p, a) < sideM)));
  }
  assert.equal((await open('Normandy')).islands, null);
});

/** Metres above the sea, as the charts of the world have them: nobody has read these in DCS. */
const ELEVATION_M = { 'Andersen AFB': 187, 'Antonio B. Won Pat Intl': 91, 'Saipan Intl': 65, 'Tinian Intl': 83, 'Rota Intl': 185, 'Olf Orote': 27,
  'Pagan Airstrip': 12 };

test('the relief is that of the real world: the airfields are as high as on its charts, and their stands are level', () => {
  const off = Object.entries(ELEVATION_M).map(([name, metres]) => [name, Math.round(today.altitudeM(named(today, name)) - metres)]);
  assert.ok(off.every(([, metres]) => Math.abs(metres) <= 15), JSON.stringify(off));
  for (const terrain of [today, then]) {
    assert.equal(terrain.heightsWithinM, 20);
    assert.ok(stands(terrain).every((stand) => terrain.slopeDeg(stand) <= 6));
  }
});
