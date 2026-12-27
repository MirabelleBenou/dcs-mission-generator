import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { openTerrain } from '../../../src/terrain/terrain.js';
import { bytesOf, drawPoint, nearestByHand, randomFrom, shortestByHand } from './helpers.js';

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

  test(`${file} gives the shortest ways, in the thick of the network too`, async () => {
    const { bounds, roads } = await openTerrain(data);
    const { network } = roads;
    const random = randomFrom(7);
    for (let compared = 0; compared < 4;) {
      const a = drawPoint({ bounds }, random);
      const b = { x: a.x + 40000 * (random() - 0.5), y: a.y + 40000 * (random() - 0.5) };
      if (roads.coverage(a) !== 'fine' || roads.coverage(b) !== 'fine') continue;
      const [atA, atB] = [nearestByHand(network, a), nearestByHand(network, b)];
      const path = roads.path(atA, atB);
      if (network.part[network.from[atA.edge]] !== network.part[network.from[atB.edge]]) continue;
      assert.ok(Math.abs(path.lengthM - shortestByHand(network, atA, atB)) < 1e-6);
      compared++;
    }
  });
}
