import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Camera } from '../../../../src/ui/view3d/camera.js';
import { Ground, TABLE_M } from '../../../../src/ui/view3d/ground.js';
import { isInSight, tableMesh, treesByParts } from '../../../../src/ui/view3d/meshes.js';

const hills = new Ground({ heightOf: (x, z) => 60 + 40 * Math.sin(x / 300) + 20 * Math.cos(z / 200), quality: () => 'fine' });

test('the parts of the table hold all of it, once', () => {
  const { indices, parts, far: [from, count] } = tableMesh(hills.table), squares = (hills.table.count - 1) ** 2;
  assert.equal(parts.reduce((sum, part) => sum + part.count, 0), squares * 6);
  assert.deepEqual([from, count], [squares * 6, squares * 6 / 4]);
  assert.equal(indices.length, from + count);
  assert.ok(indices.every(index => index < hills.table.count ** 2));
});

test('a tree is in the part whose ground is under it', () => {
  const { parts } = tableMesh(hills.table), trees = [[-1499, -1499], [0, 0], [740, -260], [1499, 1499]].map(([x, z]) => ({ x, z }));
  treesByParts(trees, TABLE_M).forEach((some, i) => some.forEach(({ x, z }) => {
    const [west, east, , , north, south] = parts[i].box;
    assert.ok(x >= west && x <= east && z >= north && z <= south);
  }));
});

test('what is in the picture is drawn, and most of the rest is not', () => {
  const camera = new Camera({ ground: hills, calm: () => true }), { parts } = tableMesh(hills.table);
  camera.resize(1000, 600);
  const drawn = () => parts.filter(({ box }) => isInSight(box, camera.compute(0).matrix, 1));
  assert.equal(drawn().length, parts.length, 'the whole table');
  camera.zoom(0.08);
  const some = drawn();
  assert.ok(some.length > 0 && some.length < 8, `${some.length} parts`);
  for (const pixel of [[10, 10], [500, 300], [990, 590]]) {
    const { eye } = camera.frame, way = camera.ray(pixel), metres = camera.hitGround(way);
    if (metres === Infinity) continue;
    const [x, z] = [0, 2].map(axis => eye[axis] + way[axis] * metres);
    assert.ok(some.some(({ box: [west, east, , , north, south] }) => x >= west && x <= east && z >= north && z <= south));
  }
});
