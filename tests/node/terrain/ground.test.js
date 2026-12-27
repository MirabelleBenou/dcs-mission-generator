import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BlockGrid } from '../../../src/terrain/grid.js';
import { drawPoint, openTestTerrain, randomFrom } from './helpers.js';

const terrain = await openTestTerrain();

test('a grid gives each cell its value, in even and in mixed blocks, and -1 off the map', () => {
  const values = Array.from({ length: 256 }, (_, i) => (i * 7) % 16);
  const pairs = Array.from({ length: 128 }, (_, i) => values[2 * i] | (values[2 * i + 1] << 4));
  const meta = { north: 1600, west: 0, cellM: 100, rows: 16, columns: 32 };
  const grid = new BlockGrid({ meta, data: Uint8Array.from([3, 255, ...pairs]) });
  for (let row = 0; row < 16; row++) {
    assert.equal(grid.at({ x: 1600 - row * 100, y: 0 }), 3);
    for (let column = 0; column < 16; column++) {
      assert.equal(grid.at({ x: 1550 - row * 100, y: 1650 + column * 100 }), values[row * 16 + column]);
    }
  }
  for (const point of [{ x: 1601, y: 50 }, { x: 0, y: 50 }, { x: 50, y: -1 }, { x: 50, y: 3200 }, { x: NaN, y: 0 }]) {
    assert.equal(grid.at(point), -1);
  }
});

test('ground and slope answer everywhere, and refuse what is off the map', () => {
  const random = randomFrom(1);
  const seen = new Set();
  for (let i = 0; i < 5000; i++) {
    const point = drawPoint(terrain, random);
    seen.add(terrain.ground(point));
    assert.ok([...terrain.slopeStepsDeg, 90].includes(terrain.slopeDeg(point)));
  }
  assert.deepEqual([...seen].sort(), ['airfield', 'forest', 'free', 'town', 'water']);
  const away = { x: terrain.bounds.maxX + 1, y: terrain.bounds.minY };
  assert.equal(terrain.ground(away), 'outside');
  assert.equal(terrain.slopeDeg(away), 90);
  assert.equal(terrain.freeShare(away, 0), 0);
});

test('no runway, no stand and no building stands on free ground', () => {
  for (const airfield of terrain.airfields) {
    for (const place of [...airfield.runways, ...airfield.stands]) assert.equal(terrain.ground(place), 'airfield');
  }
  const middle = { x: (terrain.bounds.minX + terrain.bounds.maxX) / 2, y: (terrain.bounds.minY + terrain.bounds.maxY) / 2 };
  const buildings = terrain.buildings.near(middle, 20000);
  assert.ok(buildings.length > 50);
  for (const building of buildings) assert.notEqual(terrain.ground(building), 'free');
});

test('the free share counts the cells centred in the circle', () => {
  const random = randomFrom(2);
  for (let i = 0; i < 300; i++) {
    const point = drawPoint(terrain, random);
    const radiusM = 150 + random() * 600;
    let cells = 0;
    let free = 0;
    for (let x = terrain.bounds.minX - 950; x < terrain.bounds.maxX + 1000; x += 100) {
      if (Math.abs(x - point.x) > radiusM) continue;
      for (let y = terrain.bounds.minY - 950; y < terrain.bounds.maxY + 1000; y += 100) {
        if (Math.hypot(x - point.x, y - point.y) > radiusM) continue;
        cells++;
        if (terrain.ground({ x, y }) === 'free') free++;
      }
    }
    assert.equal(terrain.freeShare(point, radiusM), free / cells);
  }
});

test('a circle smaller than a cell answers for the cell it is in', () => {
  const corner = { x: terrain.bounds.minX + 1, y: terrain.bounds.maxY - 1 };
  assert.equal(terrain.freeShare(corner, 0), terrain.ground(corner) === 'free' ? 1 : 0);
});

test('nothing in a terrain can be changed', () => {
  assert.throws(() => { terrain.airfields[0].runways[0].x = 0; }, TypeError);
  assert.throws(() => { terrain.bounds.minX = 0; }, TypeError);
});
