import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { distance } from '../../../src/core/geo.js';
import { loadTables } from '../../../src/core/tables.js';
import { fromLatLon, hasProjection, mgrsOf, squareOf, toLatLon } from '../../../src/export/projection.js';
import { bareTerrain } from '../../../src/terrain/bare.js';
import { openTerrain } from '../../../src/terrain/terrain.js';

/** Points as the code of Mission Plan gives them: theatre, x, y, latitude, longitude, MGRS. */
const POINTS = JSON.parse(fs.readFileSync(new URL('./mission_plan_points.json', import.meta.url), 'utf8'));
const METRES_PER_DEGREE = 111320, TERRAINS = new URL('../../../data/terrain/', import.meta.url);

test('a point has the same latitude, longitude and MGRS as in Mission Plan, on every map that has a projection', () => {
  for (const [theatre, x, y, lat, lon, mgrs] of POINTS) {
    const place = toLatLon(theatre, { x, y }),
      back = fromLatLon(theatre, { lat, lon });
    const off = Math.hypot(place.lat - lat, place.lon - lon) * METRES_PER_DEGREE;
    assert.ok(off < 0.1, `${theatre} ${x} ${y}: ${off} m`);
    assert.ok(Math.hypot(back.x - x, back.y - y) < 0.1, `${theatre}: and back`);
    assert.equal(mgrsOf(theatre, { x, y }), mgrs);
  }
  assert.ok(new Set(POINTS.map(([theatre]) => theatre)).size === 12 && !hasProjection('Nowhere'));
});

/** Public coordinates of real airfields (degrees). DCS does not put its point where they put theirs: 2 km of room. */
const REAL = [
  ['Iraq', 'Baghdad International Airport', 33.2625, 44.2346],
  ['Iraq', 'Balad Airbase', 33.9402, 44.3616],
  ['Iraq', 'Al-Taquddum Airport', 33.3381, 43.5971],
  ['MarianaIslandsWWII', 'Isley', 15.119, 145.7294],
  ['MarianaIslandsWWII', 'Ushi', 15.07, 145.6387],
  ['MarianaIslandsWWII', 'Agana', 13.4834, 144.796],
];

test('the airfields of Iraq and of the Marianas of 1944 are where the real ones are', async () => {
  const tables = loadTables(), files = JSON.parse(fs.readFileSync(new URL('index.json', TERRAINS), 'utf8')), maps = {};
  for (const [theatre, name, lat, lon] of REAL) {
    maps[theatre] ??= files[theatre] ? await openTerrain(new Uint8Array(fs.readFileSync(new URL(files[theatre].file, TERRAINS))), tables)
      : bareTerrain(theatre, tables);
    const airfield = maps[theatre].airfields.find((one) => one.name === name);
    const off = distance(airfield, fromLatLon(theatre, { lat, lon }));
    assert.ok(off < 2000, `${theatre}, ${name}: ${off} m`);
  }
});

test('every point of a square of one kilometre is told as the middle of the square', () => {
  for (const [theatre, x, y, , , mgrs] of POINTS) {
    const square = squareOf(theatre, { x, y }),
      [zone, letters, east, north] = mgrs.split(' ');
    assert.equal(square.mgrs, `${zone} ${letters} ${east.slice(0, 2)} ${north.slice(0, 2)}`);
    assert.ok(Math.hypot(square.x - x, square.y - y) < 710, 'half a diagonal at most');
    const again = squareOf(theatre, square);
    assert.ok(Math.hypot(again.x - square.x, again.y - square.y) < 0.001);
  }
  const corner = squareOf('Syria', { x: 78000, y: 128000 });
  for (const [north, east] of [[300, 0], [0, -300], [-400, 200]])
    assert.deepEqual(squareOf('Syria', { x: corner.x + north, y: corner.y + east }), corner);
});

test('fewer digits name a larger square that holds the point', () => {
  assert.equal(mgrsOf('Syria', { x: 103485.98, y: 82766.67 }), '37S BV 99965 83351');
  assert.equal(mgrsOf('Syria', { x: 103485.98, y: 82766.67 }, 3), '37S BV 999 833');
});
