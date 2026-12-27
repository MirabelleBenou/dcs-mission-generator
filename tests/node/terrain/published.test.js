import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { openTerrain } from '../../../src/terrain/terrain.js';
import { bytesOf } from './helpers.js';

const index = JSON.parse(new TextDecoder().decode(bytesOf('data/terrain/index.json')));

for (const [theatre, { file, sha256, bytes }] of Object.entries(index)) {
  const data = bytesOf(`data/terrain/${file}`);

  test(`${file} is the file the index names`, () => {
    const digest = createHash('sha256').update(data).digest('hex');
    assert.equal(digest, sha256);
    assert.equal(data.length, bytes);
    assert.equal(file, `${theatre}-${digest.slice(0, 12)}.mgt`);
  });

  test(`${file} opens, says where it comes from, and holds together`, async () => {
    const terrain = await openTerrain(data);
    assert.equal(terrain.theatre, theatre);
    assert.ok(terrain.credits && terrain.sources.length && terrain.edition);
    for (const airfield of terrain.airfields) {
      for (const runway of airfield.runways) assert.equal(terrain.ground(runway), 'airfield');
    }
    for (const bridge of terrain.bridges.filter((b) => b.kind === 'road')) {
      assert.ok(terrain.roads.nearest(bridge, 100), `bridge ${bridge.id} has a road`);
    }
    for (const places of [terrain.airfields, terrain.bridges]) {
      assert.equal(new Set(places.map((p) => p.id)).size, places.length);
    }
  });
}
