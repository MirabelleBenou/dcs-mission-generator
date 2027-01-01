/** Nevada: its airfields and their runways, its lakes, its roads, and a relief that was read on the contour lines of the F10 map. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { distance } from '../../../src/core/geo.js';
import { loadTables } from '../../../src/core/tables.js';
import { longestRunwayM } from '../../../src/core/runways.js';
import { fromLatLon } from '../../../src/export/projection.js';
import { openTerrain } from '../../../src/terrain/terrain.js';
import { bytesOf } from './helpers.js';

const { Nevada: { file } } = JSON.parse(new TextDecoder().decode(bytesOf('data/terrain/index.json')));
const terrain = await openTerrain(bytesOf(`data/terrain/${file}`));
const at = (lat, lon) => fromLatLon('Nevada', { lat, lon });
const named = (name) => terrain.airfields.find((airfield) => airfield.name === name);
/** Their strips are drawn on the tiles in the colour of the ground, or beside a dry lake of the grey of concrete. */
const WITHOUT_RUNWAY = ['Echo Bay', 'Lincoln County', 'Mina'];
/** The compass is twelve degrees east there, and a name is rounded to ten. */
const EAST_DEG = 12;

test('it has the airfields and the stands of the game, where Mission Plan has them', () => {
  assert.deepEqual([terrain.airfields.length, terrain.airfields.flatMap(({ stands }) => stands).length], [17, 632]);
  assert.ok(distance(named('Nellis'), at(36.236, -115.034)) < 3000);
});

test('the runways that the tiles show go by their numbers, and are as long as in the world', () => {
  assert.deepEqual(terrain.airfields.filter(({ runways }) => !runways.length).map(({ name }) => name), WITHOUT_RUNWAY);
  for (const { name, runways } of terrain.airfields) {
    for (const { ends, headingDeg, lengthM, widthM } of runways) {
      const off = Math.abs((headingDeg - EAST_DEG - 10 * parseInt(ends[0], 10) + 540) % 360 - 180);
      const said = `${name} ${ends}: ${headingDeg}, ${lengthM}`;
      assert.ok(off <= 16 && lengthM >= 600 && lengthM <= 5600 && widthM >= 14 && widthM <= 80, said);
    }
  }
  const metres = (name) => Math.round(longestRunwayM(named(name)) / 100) * 100;
  assert.deepEqual(['Nellis', 'Creech', 'Tonopah Test Range', 'Laughlin'].map(metres), [3100, 2700, 3600, 2300]);
});

test('Lake Mead is water, and a dry lake is ground', () => {
  const lake = at(36.13, -114.42), dry = at(36.55, -115.0);
  assert.equal(terrain.ground(lake), 'water');
  assert.equal(terrain.slopeDeg(lake), terrain.slopeStepsDeg[0]);
  assert.notEqual(terrain.ground(dry), 'airfield');
});

/** Feet above the sea, as the charts of the world have them: nobody has read these in DCS. */
const ELEVATION_FT = { Nellis: 1870, Creech: 3133, 'McCarran International': 2181, 'Groom Lake': 4462, Beatty: 3170, Mesquite: 1978,
  Laughlin: 701, 'Boulder City': 2203, Tonopah: 5430, 'Tonopah Test Range': 5549, Jean: 2835, 'Lincoln County': 4816 };

test('its relief is that of the world to some twenty metres, a hundred at worst, and says how sure it is', () => {
  assert.equal(terrain.heightsWithinM, 20);
  const off = Object.entries(ELEVATION_FT).map(([name, feet]) => [name, Math.round(terrain.altitudeM(named(name)) - feet * 0.3048)]);
  const metres = off.map(([, one]) => Math.abs(one)).sort((a, b) => a - b), middle = (metres[5] + metres[6]) / 2;
  assert.ok(middle <= 25 && metres.at(-1) <= 120, JSON.stringify(off));
});

test('its roads are known on the whole of its detailed part, and lead from an airfield to another', () => {
  const everywhere = ['Nellis', 'Mina', 'Laughlin', 'Lincoln County', 'Beatty'];
  assert.deepEqual(everywhere.map((name) => terrain.roads.coverage(named(name))), everywhere.map(() => 'fine'));
  const { lengthM } = terrain.roads.path(named('Creech'), named('Nellis'));
  assert.ok(lengthM > 60000 && lengthM < 110000, String(lengthM));
});

test('it has no sea, and is said to have none when it is opened with the tables', async () => {
  assert.equal((await openTerrain(bytesOf(`data/terrain/${file}`), loadTables())).isLandlocked, true);
  assert.equal(terrain.isLandlocked, false, 'without them, nobody can tell');
});
