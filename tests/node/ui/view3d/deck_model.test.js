/** The ships in 3D whose deck has a plan: their deck has its outline, and what is put on it stands on it. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadTables } from '../../../../src/core/tables.js';
import { trianglesOf } from '../../../../src/ui/view3d/models-deck.js';
import { shapeOf } from '../../../../src/ui/view3d/units.js';
import { VERTEX_NUMBERS } from '../../../../src/ui/view3d/shape.js';

const tables = loadTables();
const areaOf = (path) => Math.abs(path.reduce((sum, [x, y], i) => {
  const [nextX, nextY] = path[(i + 1) % path.length];
  return sum + x * nextY - nextX * y;
}, 0)) / 2;

test('a deck and an island are cut in triangles that cover them, and nothing else', () => {
  for (const { types, outline, island, lifts } of tables.decks.plans) for (const path of [outline, ...island, ...lifts]) {
    const covered = trianglesOf(path).reduce((sum, triangle) => sum + areaOf(triangle), 0);
    assert.ok(Math.abs(covered - areaOf(path)) < 0.5, `${types[0]}: ${covered} of ${areaOf(path)}`);
  }
});

test('the model of a ship goes as far as its plan, from the same point', () => {
  for (const { types: [type], outline } of tables.decks.plans) {
    const { vertices, kind } = shapeOf(tables, 'ship', { type, kind: null }), seen = { ahead: -Infinity, right: -Infinity };
    for (let i = 0; i < vertices.length; i += VERTEX_NUMBERS) {
      seen.ahead = Math.max(seen.ahead, -vertices[i + 2]);
      seen.right = Math.max(seen.right, vertices[i]);
    }
    assert.equal(kind, 'plannedDeck');
    assert.ok(Math.abs(seen.ahead - Math.max(...outline.map(([ahead]) => ahead))) < 0.1, type);
    assert.ok(seen.right >= Math.max(...outline.map(([, right]) => right)) - 0.1, type);
  }
  assert.equal(shapeOf(tables, 'ship', { type: 'PERRY', kind: null }).kind, 'ship');
});
