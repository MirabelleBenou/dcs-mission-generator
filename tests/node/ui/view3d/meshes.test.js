import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Camera } from '../../../../src/ui/view3d/camera.js';
import { Ground, PIECE_M } from '../../../../src/ui/view3d/ground.js';
import { countryMesh, isInSight, pieceMesh, sideNumbers } from '../../../../src/ui/view3d/meshes.js';
import { plantPiece } from '../../../../src/ui/view3d/trees.js';

const hills = new Ground({ heightOf: (x, z) => 60 + 40 * Math.sin(x / 300) + 20 * Math.cos(z / 200), quality: () => 'fine' });
const pieces = [...hills.pieces.values()], near = (a, b, within = 0.01) => assert.ok(Math.abs(a - b) <= within, `${a} is not ${b}`);
/** x, y, z and slopes of a point of a mesh. */
const pointOf = ({ lists: [{ numbers }] }, index) => [...numbers.slice(index * 5, index * 5 + 5)];

test('the pieces hold all of the table, once, and from afar with a quarter of the triangles', () => {
  const squares = (PIECE_M / 25) ** 2;
  assert.equal(pieces.length * PIECE_M ** 2, 3000 ** 2);
  for (const piece of pieces) {
    const mesh = pieceMesh(piece), { indices, close, far, box: [west, east, low, high, north, south] } = mesh;
    assert.deepEqual([close, far], [[0, squares * 6], [squares * 6, squares * 6 / 4]]);
    assert.equal(indices.length, close[1] + far[1]);
    for (const index of new Set(indices)) {
      const [x, y, z] = pointOf(mesh, index);
      assert.ok(x >= west && x <= east && y >= low && y <= high && z >= north && z <= south);
    }
  }
});

test('two pieces that touch have the same points and the same slopes where they do: no seam', () => {
  const [one, other] = [[-375, 375], [375, 375]].map(([x, z]) => pieceMesh(hills.pieceAt(x, z)));
  const edge = mesh => new Map([...new Set(mesh.indices)].map(index => pointOf(mesh, index)).filter(([x]) => x === 0)
    .map(point => [point[2], point]));
  const [left, right] = [edge(one), edge(other)];
  assert.equal(left.size, 31);
  for (const [z, point] of left) point.forEach((value, i) => near(value, right.get(z)[i], 1e-4));
});

test('the country is cut in squares as large as the pieces, each where one would be', () => {
  const { squares, indices } = countryMesh(hills.around);
  assert.equal(squares.reduce((sum, { count }) => sum + count, 0), indices.length);
  for (const piece of pieces) assert.equal(squares.filter(({ x, z }) => x === piece.x && z === piece.z).length, 1);
});

test('the sides of the table follow the ground wherever it is', () => {
  for (const [x, z] of [[0, 0], [333.3, -12.7], [-700, 610]]) {
    Object.assign(hills.table, { x, z });
    const numbers = sideNumbers(hills);
    for (let i = 0; i < numbers.length; i += 5) {
      const [east, height, south] = numbers.slice(i, i + 3);
      near(Math.max(Math.abs(east - x), Math.abs(south - z)), 1500);
      near(height, hills.heightAt(east, south), 0.05);
    }
  }
  Object.assign(hills.table, { x: 0, z: 0 });
});

test('a tree is on the piece whose ground is under it, and there are never too many', () => {
  const all = { isWood: () => true, woodM2: PIECE_M ** 2, key: 12 };
  for (const { x, z } of pieces) {
    const trees = plantPiece({ ...all, x, z }, PIECE_M, 13);
    assert.ok(trees.length > 900 && trees.length < 1500, `${trees.length}`);
    assert.ok(trees.every(tree => Math.max(Math.abs(tree.x - x), Math.abs(tree.z - z)) < PIECE_M / 2));
  }
});

test('what is in the picture is drawn, and most of the rest is not', () => {
  const camera = new Camera({ ground: hills, calm: () => true }), parts = pieces.map(pieceMesh);
  camera.resize(1000, 600);
  const drawn = () => parts.filter(({ box }) => isInSight(box, camera.compute(0).matrix, 1));
  assert.equal(drawn().length, parts.length, 'the whole table');
  camera.zoom(0.08);
  const some = drawn();
  assert.ok(some.length > 0 && some.length < 6, `${some.length} pieces`);
  for (const pixel of [[10, 10], [500, 300], [990, 590]]) {
    const { eye } = camera.frame, way = camera.ray(pixel), metres = camera.hitGround(way);
    if (metres === Infinity) continue;
    const [x, z] = [0, 2].map(axis => eye[axis] + way[axis] * metres);
    assert.ok(some.some(({ box: [west, east, , , north, south] }) => x >= west && x <= east && z >= north && z <= south));
  }
});
