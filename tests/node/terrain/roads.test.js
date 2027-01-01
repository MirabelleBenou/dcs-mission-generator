import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drawPoint, nearestByHand, openTestTerrain, randomFrom, shortestByHand } from './helpers.js';

const terrain = await openTestTerrain();
const { roads } = terrain;

function lengthOf(points) {
  return points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - points[i].x, p.y - points[i].y), 0);
}

test('the nearest road is the nearest of all', () => {
  const random = randomFrom(3);
  for (let i = 0; i < 500; i++) {
    const point = drawPoint(terrain, random);
    const expected = nearestByHand(roads.network, point);
    const found = roads.nearest(point, 30000);
    assert.ok(Math.abs(found.distanceM - expected.distanceM) < 1e-6);
    assert.ok(Math.abs(Math.hypot(found.x - point.x, found.y - point.y) - found.distanceM) < 1e-6);
    assert.ok(found.headingDeg >= 0 && found.headingDeg < 180);
    assert.equal(roads.nearest(point, expected.distanceM - 0.01), null);
    assert.ok(roads.nearest(point, expected.distanceM + 0.01));
  }
});

test('whether a road passes by is what the nearest one says, near it, far from it and off the map', () => {
  const random = randomFrom(5), { minX, maxX, minY, maxY } = terrain.bounds, said = { true: 0, false: 0 };
  const middleY = (minY + maxY) / 2;
  const places = [{ x: minX, y: minY }, { x: maxX, y: maxY }, { x: minX - 40, y: middleY }, { x: maxX + 40, y: middleY }];
  for (let i = 0; i < 400; i++) places.push(drawPoint(terrain, random));
  for (const point of places) {
    const nearest = roads.nearest(point, 4000), awayM = nearest?.distanceM ?? 4000;
    for (const withinM of [12, 60, 500, 1500, awayM, awayM * 0.999, awayM * 1.001]) {
      const passes = roads.passesBy(point, withinM);
      assert.equal(passes, roads.nearest(point, withinM) !== null, `${withinM} m from ${JSON.stringify(point)}`);
      said[passes]++;
    }
  }
  assert.ok(said.true > 100 && said.false > 100, JSON.stringify(said));
});

test('the roads near a point are all there, whole, and no other', () => {
  const random = randomFrom(9);
  const { network } = roads;
  for (let i = 0; i < 60; i++) {
    const point = drawPoint(terrain, random);
    const radiusM = 200 + 2000 * random();
    const expected = [];
    for (let e = 0; e < network.edges; e++) {
      const line = Array.from({ length: network.start[e + 1] - network.start[e] },
        (_, k) => ({ x: network.x[network.start[e] + k], y: network.y[network.start[e] + k] }));
      if (distanceToLine(point, line) <= radiusM) expected.push({ main: network.main[e] === 1, points: line });
    }
    assert.deepEqual(roads.near(point, radiusM), expected);
  }
});

function distanceToLine(point, line) {
  const network = { x: line.map((p) => p.x), y: line.map((p) => p.y), start: [0, line.length], edges: 1 };
  return nearestByHand(network, point).distanceM;
}

test('a path is the shortest one, joins the two points and follows the roads', () => {
  const random = randomFrom(4);
  let found = 0;
  for (let i = 0; i < 400; i++) {
    const a = drawPoint(terrain, random);
    const b = i % 4 ? drawPoint(terrain, random) : { x: a.x + 300 * random(), y: a.y + 300 * random() };
    const [atA, atB] = [nearestByHand(roads.network, a), nearestByHand(roads.network, b)];
    const path = roads.path(a, b, { maxOffRoadM: 30000 });
    if (!path || Math.abs(path.offRoadM[0] - atA.distanceM) > 1e-6 || Math.abs(path.offRoadM[1] - atB.distanceM) > 1e-6) continue;
    found++;
    assert.ok(Math.abs(path.lengthM - shortestByHand(roads.network, atA, atB)) < 1e-6);
    assert.ok(Math.abs(path.lengthM - lengthOf(path.points)) < 1e-6);
    const [first, last] = [path.points[0], path.points.at(-1)];
    assert.ok(Math.hypot(first.x - atA.x, first.y - atA.y) < 1e-6 && Math.hypot(last.x - atB.x, last.y - atB.y) < 1e-6);
    for (const point of path.points) assert.ok(roads.nearest(point).distanceM < 1e-6);
  }
  assert.ok(found > 300);
});

test('a path back is as long as the path there', () => {
  const random = randomFrom(5);
  for (let i = 0; i < 100; i++) {
    const [a, b] = [drawPoint(terrain, random), drawPoint(terrain, random)];
    const [there, back] = [roads.path(a, b, { maxOffRoadM: 30000 }), roads.path(b, a, { maxOffRoadM: 30000 })];
    assert.equal(there === null, back === null);
    if (there) assert.ok(Math.abs(there.lengthM - back.lengthM) < 1e-6);
  }
});

test('no path when a point has no road in reach, or when the roads do not meet', () => {
  const { network } = roads;
  const away = { x: terrain.bounds.maxX, y: terrain.bounds.minY };
  const far = nearestByHand(roads.network, away).distanceM;
  const onRoad = { x: network.nodeX[0], y: network.nodeY[0] };
  assert.equal(roads.path(away, onRoad, { maxOffRoadM: far - 1 }), null);
  const apart = network.part.findIndex((part) => part !== network.part[0]);
  assert.ok(apart > 0, 'the test terrain has two separate networks');
  const other = { x: network.nodeX[apart], y: network.nodeY[apart] };
  assert.equal(roads.path(onRoad, other, { maxOffRoadM: 1 }), null);
});

test('a way that is longer than what is wanted is none, and one that is not stays the same', () => {
  const random = randomFrom(9);
  let [a, b, whole] = [];
  while (!(whole?.lengthM > 1000)) {
    [a, b] = [drawPoint(terrain, random), drawPoint(terrain, random)];
    whole = roads.path(a, b, { maxOffRoadM: 30000 });
  }
  assert.deepEqual(roads.path(a, b, { maxOffRoadM: 30000, longestM: whole.lengthM }), whole);
  assert.equal(roads.path(a, b, { maxOffRoadM: 30000, longestM: whole.lengthM - 1 }), null);
});

test('the same point twice makes a path of no length', () => {
  const point = { x: roads.network.x[1], y: roads.network.y[1] };
  const path = roads.path(point, point);
  assert.equal(path.lengthM, 0);
  assert.equal(path.points.length, 1);
});

test('the coverage says where every road is known', () => {
  assert.equal(roads.coverage({ x: terrain.bounds.minX + 500, y: 5000 }), 'fine');
  assert.equal(roads.coverage({ x: terrain.bounds.maxX - 500, y: 5000 }), 'main');
});

test('a way crosses the edge of a fine zone', () => {
  const path = roads.path({ x: terrain.bounds.minX + 500, y: 5000 }, terrain.airfields[0]);
  assert.deepEqual(new Set(path.points.map((point) => roads.coverage(point))), new Set(['fine', 'main']));
});
