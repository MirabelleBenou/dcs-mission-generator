import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Ground, TABLE_M, cubicAt, heightSource, toDcs, toView } from '../../../../src/ui/view3d/ground.js';

const centre = { x: 1000, y: -2000 };
const near = (a, b, within = 1e-3) => assert.ok(Math.abs(a - b) <= within, `${a} is not ${b}`);
/** Tiles of 60 m, whose heights follow a function of DCS metres. */
const reliefOf = (metresAt, columns = 300) => ({
  columns, rows: columns, place: ({ x, y }) => [(y - centre.y) / 60 + columns / 2, (centre.x - x) / 60 + columns / 2],
  metres: Float32Array.from({ length: columns ** 2 }, (_, i) => metresAt({
    x: centre.x - (Math.floor(i / columns) - columns / 2) * 60, y: centre.y + (i % columns - columns / 2) * 60 })),
});
const slope = ({ x, y }) => 500 + 0.1 * (x - centre.x) - 0.05 * (y - centre.y);

test('north is ahead, east is to the right, and the way back gives the same point', () => {
  assert.deepEqual(toView(centre, { x: 1100, y: -1950 }), { x: 50, z: -100 });
  assert.deepEqual(toDcs(centre, toView(centre, { x: 1234, y: -987 })), { x: 1234, y: -987 });
});

test('between the points of the tiles, the ground follows a curve that goes through them', () => {
  const relief = reliefOf(({ x, y }) => 300 + 20 * Math.sin(x / 200) * Math.cos(y / 150));
  for (const [column, row] of [[140, 150], [151, 149]]) near(cubicAt(relief, [column, row]), relief.metres[row * 300 + column]);
  near(cubicAt(reliefOf(slope), [140.3, 151.8]), slope({ x: centre.x - 1.8 * 60, y: centre.y - 9.7 * 60 }), 0.01);
  assert.ok(Number.isNaN(cubicAt(relief, [0.5, 100])));
});

test('the ground has the heights of the relief, above the lowest point of the table', () => {
  const ground = new Ground(heightSource({ centre, relief: reliefOf(slope), terrain: null }));
  assert.equal(ground.quality, 'fine');
  near(ground.baseM, 500 - 150 - 75, 0.01);
  near(ground.range[0], 0, 0.01);
  near(ground.range[1], 450, 0.01);
  for (const [x, z] of [[0, 0], [-1400, 900], [710, -333], [3000, 0], [-6000, 5000]]) {
    near(ground.heightAt(x, z) + ground.baseM, slope(toDcs(centre, { x, z })), 0.05);
  }
  const [east, south] = ground.slopeAt(200, 300);
  near(east, -0.05);
  near(south, -0.1);
});

test('without tiles the altitudes of the terrain file do, and the view says so; without either, the ground is flat', () => {
  const terrain = { altitudeM: ({ x }) => (x > 5000 ? null : 420) };
  const rough = new Ground(heightSource({ centre, relief: null, terrain }));
  assert.equal(rough.quality, 'coarse');
  assert.equal(rough.baseM, 420);
  const flat = new Ground(heightSource({ centre, relief: null, terrain: null }));
  assert.equal(flat.quality, 'flat');
  assert.deepEqual(flat.range, [0, 0]);
});

test('a hole in the tiles is the sea, unless the terrain file knows a ground there', () => {
  const relief = reliefOf(point => (point.y < centre.y ? NaN : 30));
  assert.equal(new Ground(heightSource({ centre, relief, terrain: { altitudeM: () => 0 } })).quality, 'fine');
  assert.equal(new Ground(heightSource({ centre, relief, terrain: { altitudeM: () => 25 } })).quality, 'coarse');
});

test('a line meets the ground where it is, exaggerated or not, and nothing beside the table', () => {
  const ground = new Ground(heightSource({ centre, relief: reliefOf(slope), terrain: null }));
  for (const stretch of [1, 2]) {
    const from = [100, ground.heightAt(100, 200) * stretch + 1000, 200], metres = ground.hit(from, [0, -1, 0], 5000, stretch);
    near(metres, 1000, 0.5);
  }
  assert.equal(ground.hit([0, 2000, 0], [0, 1, 0], 9000), Infinity);
  const beside = [TABLE_M, 3000, 0];
  assert.equal(ground.hit(beside, [0, -1, 0], 9000, 1, ground.table), Infinity);
  assert.ok(ground.hit(beside, [0, -1, 0], 9000) < 3000);
});
