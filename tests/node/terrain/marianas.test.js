/** The Marianas, today and in 1944: islands in a wide sea, a jungle whose clearings count, and the relief of the real world. */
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

test('the sea is where DCS has its own, and so is the land', () => {
  // one point in twenty of those asked to `land.getSurfaceType`, in DCS World 2.9.32, on 1 January 2027: north, east, 1 for water
  const { MarianaIslands: points } = JSON.parse(new TextDecoder().decode(bytesOf('tests/fixtures/terrain/ground_of_dcs.json')));
  const wrong = { sea: 0, land: 0 };
  for (const [x, y, isWater] of points) {
    const said = today.ground({ x, y });
    if (isWater && said === 'free') wrong.sea += 1;
    if (!isWater && said === 'water') wrong.land += 1;
  }
  assert.ok(points.length > 900 && wrong.sea === 0 && wrong.land <= 16, JSON.stringify(wrong));
});

test('no bare ground is made up where nobody has read the tiles', () => {
  for (const terrain of [today, then]) {
    const { minX, maxX, minY, maxY } = terrain.bounds, unknown = [];
    for (let x = minX + 500; x < maxX; x += 1000) for (let y = minY + 500; y < maxY; y += 1000) {
      if (terrain.ground({ x, y }) === 'free' && terrain.altitudeM({ x, y }) === null) unknown.push({ x, y });
    }
    // the basemap has no relief on 4 km2 of Agrihan, and nothing else is unknown
    assert.ok(unknown.length <= 5 && unknown.every((p) => distance(p, at(18.77, 145.67)) < 6000), JSON.stringify(unknown));
  }
  // Sarigan, that a cut in the tiles had hidden, and Anatahan beside it: no airfield is near
  for (const terrain of [today, then]) for (const place of [at(16.708, 145.78), at(16.35, 145.67)]) {
    const here = terrain.islands.middles.filter((p) => distance(p, place) < 6000);
    assert.ok(here.length > 20, JSON.stringify(place));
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
const ELEVATION_M = { 'Andersen AFB': 187, 'Antonio B. Won Pat Intl': 91, 'Saipan Intl': 65, 'Tinian Intl': 83, 'Rota Intl': 185,
  'Olf Orote': 27, 'Pagan Airstrip': 12 };

test('the relief is that of the real world: the airfields are as high as on its charts, and their stands are level', () => {
  const off = Object.entries(ELEVATION_M).map(([name, metres]) => [name, Math.round(today.altitudeM(named(today, name)) - metres)]);
  assert.ok(off.every(([, metres]) => Math.abs(metres) <= 15), JSON.stringify(off));
  for (const terrain of [today, then]) {
    assert.equal(terrain.heightsWithinM, 20);
    assert.ok(stands(terrain).every((stand) => terrain.slopeDeg(stand) <= 6));
  }
});
