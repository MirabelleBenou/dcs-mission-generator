import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drawPoint, openTestTerrain, randomFrom } from './helpers.js';

const terrain = await openTestTerrain();
const { roads } = terrain;

function lengthOf(points) {
  return points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - points[i].x, p.y - points[i].y), 0);
}

/** Every place of the network nearest to a point, segment by segment. */
function nearestByHand(point) {
  const { x, y, start, edges } = roads.network;
  let best = { distanceM: Infinity };
  for (let e = 0; e < edges; e++) {
    for (let k = start[e] + 1; k < start[e + 1]; k++) {
      const u = { x: x[k] - x[k - 1], y: y[k] - y[k - 1] };
      const square = u.x ** 2 + u.y ** 2;
      const t = square ? Math.min(1, Math.max(0, ((point.x - x[k - 1]) * u.x + (point.y - y[k - 1]) * u.y) / square)) : 0;
      const place = { x: x[k - 1] + t * u.x, y: y[k - 1] + t * u.y };
      const distanceM = Math.hypot(place.x - point.x, place.y - point.y);
      if (distanceM < best.distanceM) best = { ...place, distanceM, edge: e, alongM: along(e, k, place) };
    }
  }
  return best;
}

function along(edge, k, place) {
  const { x, y, start } = roads.network;
  let metres = Math.hypot(place.x - x[k - 1], place.y - y[k - 1]);
  for (let i = start[edge] + 1; i < k; i++) metres += Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1]);
  return metres;
}

/** The shortest way from one place to another by correcting costs until none changes: slow, and right by construction. */
function shortestByHand(a, b) {
  const { nodes, edges, from, to, length } = roads.network;
  const cost = new Float64Array(nodes).fill(Infinity);
  cost[from[a.edge]] = a.alongM;
  cost[to[a.edge]] = Math.min(cost[to[a.edge]], length[a.edge] - a.alongM);
  for (let changed = true; changed;) {
    changed = false;
    for (let e = 0; e < edges; e++) {
      for (const [p, q] of [[from[e], to[e]], [to[e], from[e]]]) {
        if (cost[p] + length[e] < cost[q]) {
          cost[q] = cost[p] + length[e];
          changed = true;
        }
      }
    }
  }
  const direct = a.edge === b.edge ? Math.abs(a.alongM - b.alongM) : Infinity;
  return Math.min(direct, cost[from[b.edge]] + b.alongM, cost[to[b.edge]] + length[b.edge] - b.alongM);
}

test('the nearest road is the nearest of all', () => {
  const random = randomFrom(3);
  for (let i = 0; i < 500; i++) {
    const point = drawPoint(terrain, random);
    const expected = nearestByHand(point);
    const found = roads.nearest(point, 30000);
    assert.ok(Math.abs(found.distanceM - expected.distanceM) < 1e-6);
    assert.ok(Math.abs(Math.hypot(found.x - point.x, found.y - point.y) - found.distanceM) < 1e-6);
    assert.ok(found.headingDeg >= 0 && found.headingDeg < 180);
    assert.equal(roads.nearest(point, expected.distanceM - 0.01), null);
    assert.ok(roads.nearest(point, expected.distanceM + 0.01));
  }
});

test('a path is the shortest one, joins the two points and follows the roads', () => {
  const random = randomFrom(4);
  let found = 0;
  for (let i = 0; i < 400; i++) {
    const a = drawPoint(terrain, random);
    const b = i % 4 ? drawPoint(terrain, random) : { x: a.x + 300 * random(), y: a.y + 300 * random() };
    const [atA, atB] = [nearestByHand(a), nearestByHand(b)];
    const path = roads.path(a, b, 30000);
    if (!path || Math.abs(path.offRoadM[0] - atA.distanceM) > 1e-6 || Math.abs(path.offRoadM[1] - atB.distanceM) > 1e-6) continue;
    found++;
    assert.ok(Math.abs(path.lengthM - shortestByHand(atA, atB)) < 1e-6);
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
    const [there, back] = [roads.path(a, b, 30000), roads.path(b, a, 30000)];
    assert.equal(there === null, back === null);
    if (there) assert.ok(Math.abs(there.lengthM - back.lengthM) < 1e-6);
  }
});

test('no path when a point has no road in reach, or when the roads do not meet', () => {
  const { network } = roads;
  const away = { x: terrain.bounds.maxX, y: terrain.bounds.minY };
  const far = nearestByHand(away).distanceM;
  const onRoad = { x: network.nodeX[0], y: network.nodeY[0] };
  assert.equal(roads.path(away, onRoad, far - 1), null);
  const apart = network.part.findIndex((part) => part !== network.part[0]);
  assert.ok(apart > 0, 'the test terrain has two separate networks');
  const other = { x: network.nodeX[apart], y: network.nodeY[apart] };
  assert.equal(roads.path(onRoad, other, 1), null);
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
