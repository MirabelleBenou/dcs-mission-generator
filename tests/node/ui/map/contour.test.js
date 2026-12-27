import assert from 'node:assert/strict';
import { test } from 'node:test';
import { around } from '../../../../src/ui/map/contour.js';

/** Is the point on the same side of every edge? */
const inside = (shape, point) => new Set(shape.map((a, i) => {
  const b = shape[(i + 1) % shape.length];
  return Math.sign((b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x));
})).size === 1;

test('the line goes around every unit, with room for a finger, and never crosses the group', () => {
  const units = [{ x: 0, y: 0 }, { x: 200, y: 10 }, { x: 90, y: 120 }, { x: 100, y: 40 }], shape = around(units);
  for (const { x, y } of units) {
    for (const [right, down] of [[0, 0], [28, 0], [-28, 0], [0, 28], [0, -28]]) assert.ok(inside(shape, { x: x + right, y: y + down }));
  }
  assert.ok(!inside(shape, { x: 200, y: 120 }));
});
