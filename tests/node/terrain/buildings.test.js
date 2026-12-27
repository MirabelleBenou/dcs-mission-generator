import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drawPoint, openTestTerrain, randomFrom } from './helpers.js';

const terrain = await openTestTerrain();
const { minX, maxX, minY, maxY } = terrain.bounds;
const all = terrain.buildings.near({ x: (minX + maxX) / 2, y: (minY + maxY) / 2 }, 30000);

test('the buildings near a point are all there, the nearest first', () => {
  const random = randomFrom(6);
  for (let i = 0; i < 300; i++) {
    const point = i % 2 ? drawPoint(terrain, random) : all[Math.floor(random() * all.length)];
    const found = terrain.buildings.near(point, 700);
    const centresInside = all.filter((b) => Math.hypot(b.x - point.x, b.y - point.y) <= 700);
    for (const b of centresInside) assert.ok(found.some((f) => f.x === b.x && f.y === b.y));
    for (const [k, b] of found.entries()) {
      const toCentre = Math.hypot(b.x - point.x, b.y - point.y);
      assert.ok(b.distanceM <= 700 && b.distanceM <= toCentre && b.distanceM >= toCentre - Math.hypot(b.lengthM, b.widthM) / 2 - 1e-6);
      assert.ok(k === 0 || b.distanceM >= found[k - 1].distanceM);
    }
  }
});

test('the distance is to the footprint: along the heading, the walls are half a length away', () => {
  const b = all.find((candidate) => candidate.lengthM > candidate.widthM + 10);
  const angle = (b.headingDeg * Math.PI) / 180;
  const at = (metres, across) => ({
    x: b.x + metres * Math.cos(angle) - across * Math.sin(angle), y: b.y + metres * Math.sin(angle) + across * Math.cos(angle),
  });
  const distance = (point) => terrain.buildings.near(point, 200).find((f) => f.x === b.x && f.y === b.y).distanceM;
  assert.equal(distance(b), 0);
  assert.ok(Math.abs(distance(at(b.lengthM / 2 + 20, 0)) - 20) < 1e-6);
  assert.ok(Math.abs(distance(at(0, -b.widthM / 2 - 20)) - 20) < 1e-6);
});
