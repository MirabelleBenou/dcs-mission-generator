import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { loadTables } from '../../../src/core/tables.js';
import { openTerrain } from '../../../src/terrain/terrain.js';
import { FORWARDS } from '../../../src/terrain/network.js';
import { bytesOf, drawPoint, nearestByHand, randomFrom, shortestByHand } from './helpers.js';

const index = JSON.parse(new TextDecoder().decode(bytesOf('data/terrain/index.json')));
const { theatres } = loadTables().theatres;
const borders = JSON.parse(new TextDecoder().decode(bytesOf('tests/fixtures/terrain/borders.json')));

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
    const { airports } = theatres[theatre];
    assert.ok(terrain.airfields.every(({ id, name }) => airports[id] === name), 'a new mission knows its airfields by the same names');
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

  test(`${file} does not take a border between countries for a road`, { skip: !borders[theatre] && 'no border is known' }, async () => {
    const { roads } = await openTerrain(data);
    let [walked, onRoad] = [0, 0];
    for (const line of borders[theatre]) for (let i = 1; i < line.length; i++) {
      const [[x, y], [toX, toY]] = [line[i - 1], line[i]];
      const lengthM = Math.hypot(toX - x, toY - y), headingDeg = Math.atan2(toY - y, toX - x) * 180 / Math.PI;
      for (let m = 0; m < lengthM; m += 50) {
        const near = roads.nearest({ x: x + (toX - x) * m / lengthM, y: y + (toY - y) * m / lengthM }, 15);
        const askew = near && Math.abs(((near.headingDeg - headingDeg) % 180 + 270) % 180 - 90);
        walked++;
        onRoad += Number(near !== null && askew < 20);
      }
    }
    // a few roads do run along one, a hundred metres here and there
    assert.ok(walked > 1000 && onRoad < walked / 50, `${onRoad} of ${walked} places on a border are on a road that goes the same way`);
  });

  test(`${file} knows its tracks and its one-way roads, and nobody drives against one`, async () => {
    const { roads, sources, islands } = await openTerrain(data), { network } = roads;
    const count = (values, wanted) => values.reduce((sum, value) => sum + Number(value === wanted), 0);
    // roads that were read on the drawn map, for want of the road file of the game, say neither; and in the Caucasus that file has one kind
    // of road, and goes both ways on each
    const isOfTheGame = sources.some((source) => source.startsWith('DCS World road file'));
    const isPlain = !isOfTheGame || theatre === 'Caucasus';
    if (isPlain) return assert.deepEqual([count(network.track, 1), count(network.way, 0)], [0, network.edges]);
    // an edge in twelve is a track on the Marianas, where the jungle has few of them
    assert.ok(count(network.track, 1) > network.edges / (islands ? 15 : 10) && count(network.main, 1) > 1000);
    const at = (k) => ({ x: network.x[k], y: network.y[k] });
    let driven = 0;
    for (let e = 0; e < network.edges && driven < 200; e++) {
      if (!network.way[e] || network.length[e] < 100 || network.start[e + 1] - network.start[e] < 4) continue;
      const [a, b] = [at(network.start[e] + 1), at(network.start[e + 1] - 2)], [from, to] = network.way[e] === FORWARDS ? [a, b] : [b, a];
      const [there, back] = [roads.path(from, to), roads.path(to, from)];
      assert.ok(there.lengthM <= network.length[e] + 1);
      // a bend that comes back near its start has a shorter way round: by other roads, never by this one
      const [first, second] = [from, there.points.find((p) => p.x !== from.x || p.y !== from.y)], is = (p, q) => p.x === q.x && p.y === q.y;
      assert.ok(!back?.points.some((p, i) => i > 0 && is(p, first) && is(back.points[i - 1], second)), `${e} is driven backwards`);
      driven++;
    }
    assert.ok(driven > 50, `${driven}`);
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
      const byHand = shortestByHand(network, atA, atB);
      // one-way roads may leave no way at all
      if (!Number.isFinite(byHand)) assert.equal(path, null);
      else assert.ok(Math.abs(path.lengthM - byHand) < 1e-6);
      compared++;
    }
  });
}
