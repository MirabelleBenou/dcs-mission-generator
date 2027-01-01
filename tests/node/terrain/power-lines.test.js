/** The power lines of a map: what is near, what is crossed, and a map whose lines nobody knows. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PowerLines } from '../../../src/terrain/power-lines.js';
import { inSteps } from '../../../src/terrain/steps.js';
import { openTerrain } from '../../../src/terrain/terrain.js';
import { bytesOf, drawPoint, openTestTerrain, randomFrom } from './helpers.js';

const bounds = { minX: 0, maxX: 40000, minY: 0, maxY: 40000 };
const random = randomFrom(31);
const drawn = Array.from({ length: 60 }, () => {
  const line = [[random() * 40000, random() * 40000]];
  const beyond = (metres) => metres + (random() - 0.5) * 9000;
  for (let i = 0; i < 6; i++) line.push([beyond(line[i][0]), beyond(line[i][1]), ...(i % 2 ? [45] : [])]);
  return line;
});
const lines = await inSteps(PowerLines.of(drawn, bounds));
const segments = drawn.flatMap((line) => line.slice(1).map((to, i) => [line[i], to]));

test('the nearest line is the nearest of all, and none is further than what was asked', () => {
  for (let i = 0; i < 400; i++) {
    const point = drawPoint({ bounds }, random);
    const expected = Math.min(...segments.map(([a, b]) => {
      const [u, v] = [b[0] - a[0], b[1] - a[1]];
      const share = Math.min(1, Math.max(0, ((point.x - a[0]) * u + (point.y - a[1]) * v) / (u * u + v * v)));
      return Math.hypot(a[0] + share * u - point.x, a[1] + share * v - point.y);
    }));
    const found = lines.nearest(point, 40000);
    assert.ok(Math.abs(found.distanceM - expected) < 1e-6);
    assert.ok(Math.abs(Math.hypot(found.x - point.x, found.y - point.y) - expected) < 1e-6);
    assert.equal(lines.nearest(point, expected - 0.01), null);
  }
});

test('a way crosses each line that it passes, in order', () => {
  const side = (p, q, r) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  for (let i = 0; i < 300; i++) {
    const [from, to] = [drawPoint({ bounds }, random), drawPoint({ bounds }, random)];
    const passed = segments.map(([a, b]) => [{ x: a[0], y: a[1] }, { x: b[0], y: b[1] }])
      .filter(([a, b]) => side(from, to, a) !== side(from, to, b) && side(a, b, from) !== side(a, b, to));
    const found = lines.crossings(from, to);
    assert.equal(found.length, passed.length);
    found.forEach((place, k) => {
      assert.ok(lines.nearest(place, 10).distanceM < 1e-3);
      assert.ok(Math.abs(Math.hypot(place.x - from.x, place.y - from.y) - place.alongM) < 1e-6);
      assert.ok(k === 0 || found[k - 1].alongM <= place.alongM);
    });
  }
});

test('a pylon has its height, or null when nobody knows it; a bend has none', async () => {
  const { all } = await inSteps(PowerLines.of([[[0, 0], [100, 0, 0], [200, 0, 44]]], bounds));
  assert.deepEqual(all, [[{ x: 0, y: 0 }, { x: 100, y: 0, heightM: null }, { x: 200, y: 0, heightM: 44 }]]);
});

test('a file without that section says that nobody knows, and never that there is no line', async () => {
  assert.equal((await openTestTerrain()).powerLines, null);
});

const index = JSON.parse(new TextDecoder().decode(bytesOf('data/terrain/index.json')));
for (const [theatre, km] of [['Syria', 11388], ['Caucasus', 6863]]) {
  test(`${theatre}: the lines of the game are there`, async () => {
    const { powerLines } = await openTerrain(bytesOf(`data/terrain/${index[theatre].file}`));
    assert.equal(powerLines.heightM, theatre === 'Syria' ? 56 : null, 'measured in Syria alone');
    const lengthM = powerLines.all.flatMap((line) => line.slice(1).map((to, i) => Math.hypot(to.x - line[i].x, to.y - line[i].y)))
      .reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(lengthM / 1000 - km) < 2, `${lengthM / 1000} km`);
    if (theatre !== 'Syria') return;
    // where two Mi-24P of the AI died on 1 January 2027, by the places that DCS gave before and after
    assert.ok(powerLines.nearest({ x: -38273, y: 80311 }, 40).distanceM < 40);
    assert.ok(powerLines.nearest({ x: -37910, y: 79993 }, 40).distanceM < 5);
  });
}
