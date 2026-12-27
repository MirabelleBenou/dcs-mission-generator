import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { openTerrain } from '../../../../src/terrain/terrain.js';
import { aimPoints, outlineOf, sceneryNear } from '../../../../src/ui/map/scenery.js';

const terrain = await openTerrain(new Uint8Array(readFileSync('tests/fixtures/terrain/jablah.mgt')));
const [bridge] = terrain.bridges, [airfield] = terrain.airfields;
const beside = ({ x, y }, metres) => ({ x: x + metres, y });

test('the closest bridge is found, as far as a finger can miss it', () => {
  const found = sceneryNear(terrain, 'bridge', beside(bridge, 50));
  assert.deepEqual(found.pos, { x: bridge.x, y: bridge.y });
  assert.equal(found.lengthM, bridge.lengthM);
  assert.equal(sceneryNear(terrain, 'bridge', beside(bridge, -9000)), null);
});

test('a runway says whose it is', () => {
  const found = sceneryNear(terrain, 'runway', airfield);
  assert.equal(found.airfieldId, airfield.id);
  assert.ok(airfield.runways.some(({ x, y }) => x === found.pos.x && y === found.pos.y));
});

test('without a terrain only a free target can be marked', () => {
  for (const kind of ['bridge', 'building', 'runway']) assert.equal(sceneryNear(null, kind, bridge), null);
  assert.deepEqual(sceneryNear(null, 'free', { x: 1, y: 2 }).pos, { x: 1, y: 2 });
});

test('an outline turns with its target, and the points to aim at are along the runway', () => {
  const target = { x: 100, y: 200, headingDeg: 90, lengthM: 600, widthM: 20 };
  const ys = outlineOf(target, 0).map(({ y }) => Math.round(y));
  assert.deepEqual([Math.min(...ys), Math.max(...ys)], [-100, 500]);
  assert.deepEqual(aimPoints(target).map(({ x, y }) => [Math.round(x), Math.round(y)]), [[100, 100], [100, 200], [100, 300]]);
});
