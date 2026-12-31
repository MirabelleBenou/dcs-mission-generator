/** The Black Sea of the Caucasus: a file once said free, and steep, a part of it where a square of tiles had been lost. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openTerrain } from '../../../src/terrain/terrain.js';
import { bytesOf } from './helpers.js';

const { Caucasus: { file } } = JSON.parse(new TextDecoder().decode(bytesOf('data/terrain/index.json')));

/** Some 20 km off each port, and a square of 10 km of sea around. */
const OFF = { Batumi: { x: -352300, y: 596000 }, Sukhumi: { x: -229500, y: 542500 }, Sochi: { x: -172300, y: 426900 } };

test('a ship can stand off Batumi, Sukhumi and Sochi: water, and flat', async () => {
  const terrain = await openTerrain(bytesOf(`data/terrain/${file}`));
  for (const [port, { x, y }] of Object.entries(OFF)) {
    for (let north = -5000; north <= 5000; north += 500) {
      for (let east = -5000; east <= 5000; east += 500) {
        const at = { x: x + north, y: y + east };
        assert.equal(terrain.ground(at), 'water', `off ${port}, ${at.x}, ${at.y}`);
        assert.equal(terrain.slopeDeg(at), terrain.slopeStepsDeg[0], `off ${port}, ${at.x}, ${at.y}`);
      }
    }
  }
});
