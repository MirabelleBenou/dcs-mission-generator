import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Altitude } from '../../../src/terrain/altitude.js';
import { inSteps } from '../../../src/terrain/steps.js';
import { drawPoint, openTestTerrain, randomFrom } from './helpers.js';

const terrain = await openTestTerrain();
const { maxX, minY } = terrain.bounds;
const zigzag = (n) => (n < 0 ? -2 * n - 1 : 2 * n);

/** The altitudes of a section made from rows of metres, null where the relief is not known. */
function altitudeOf(rows) {
  const steps = rows.map((row) => row.map((metres) => (metres === null ? 0 : metres / 10 + 1)));
  const data = steps.flatMap((row, i) => row.map((n, j) => zigzag(n - (((row[j - 1] ?? 0) + (steps[i - 1]?.[j] ?? 0)) >> 1))));
  assert.ok(data.every((n) => n < 128), 'one byte a number');
  const meta = { north: 500 * rows.length, west: 0, cellM: 500, rows: rows.length, columns: rows[0].length, stepM: 10 };
  return inSteps(Altitude.of({ meta, data: Uint8Array.from(data) }));
}

test('the altitude is that of the points, and goes straight from one to the next', async () => {
  const altitude = await altitudeOf([[0, 100, 200], [50, 150, 250], [100, 200, null]]);
  assert.equal(altitude.at(1250, 250), 0);
  assert.equal(altitude.at(1250, 750), 100);
  assert.equal(altitude.at(1000, 750), 125);
  assert.equal(altitude.at(1000, 500), 75);
  assert.equal(altitude.at(1499, 1), 0);
  assert.ok(Number.isNaN(altitude.at(500, 1000)));
});

test('a wall hides what is below its top, and the round Earth what is far', async () => {
  const flat = Array.from({ length: 40 }, () => new Array(40).fill(0));
  const wall = flat.map((row) => row.map((_, column) => (column === 20 ? 300 : 0)));
  const west = { x: 10250, y: 250 };
  const degrees = (rise, far) => (Math.atan(rise / far) * 180) / Math.PI;
  const hidden = await altitudeOf(wall), seen = hidden.horizonDeg(west, 90, 10, 25000);
  assert.ok(Math.abs(seen - degrees(290, 10000)) < 0.05);
  assert.ok(Math.abs(hidden.horizonDeg(west, 90, 10, 5000)) < 0.2, 'the wall is out of reach');
  const level = (await altitudeOf(flat)).horizonDeg(west, 90, 10, 15000);
  assert.ok(level < 0 && level > -0.1);
});

test('the sea is at 0 and the hills are above it', () => {
  const random = randomFrom(8);
  for (let i = 0; i < 2000; i++) {
    const metres = terrain.altitudeM(drawPoint(terrain, random));
    assert.ok(metres >= 0 && metres < 3000);
  }
  assert.equal(terrain.altitudeM({ x: maxX - 300, y: minY + 300 }), 0);
});

test('from the sea, the ground rises eastwards and not westwards', () => {
  const boat = { x: terrain.bounds.minX + 9000, y: minY + 1000 };
  assert.ok(terrain.horizonDeg(boat, 90) > 0.5);
  assert.ok(terrain.horizonDeg(boat, 270) < 0);
  assert.ok(terrain.horizonDeg(boat, 90, { heightM: 2000 }) < 0, 'from high enough, nothing stands');
});

test('off the map there is no altitude and no horizon', () => {
  const away = { x: maxX + 1, y: minY };
  assert.equal(terrain.altitudeM(away), null);
  assert.equal(terrain.horizonDeg(away, 0), null);
});
