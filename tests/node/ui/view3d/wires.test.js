/** The power lines in the view: cut in steps that follow the ground, and a pylon where one is known. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PowerLines } from '../../../../src/terrain/power-lines.js';
import { inSteps } from '../../../../src/terrain/steps.js';
import { linesAround } from '../../../../src/ui/view3d/wires.js';

const bounds = { minX: -20000, maxX: 20000, minY: -20000, maxY: 20000 }, centre = { x: 0, y: 0 }, heightAt = x => 100 + x / 10;
const around = async (lines, heightM) => linesAround({ powerLines: await inSteps(PowerLines.of(lines, bounds, heightM)) }, centre, heightAt,
  { x: 0, z: 0 }, 1000);

test('a line that only passes is drawn where it passes, at the height of those of Syria', async () => {
  const { wires, pylons } = await around([[[0, -15000], [0, 15000]]]);
  assert.equal(pylons.length, 0, 'nobody knows where its pylons are');
  const east = wires.map(({ x }) => x).sort((a, b) => a - b);
  assert.ok(wires.length === 40 && east[0] === -975 && east.at(-1) === 975, `${wires.length}, ${east[0]}`);
  wires.forEach(({ x, y, z, turn, lengthM, heightM }) => {
    assert.deepEqual([Math.abs(z), y, heightM], [0, heightAt(x), 56]);
    assert.ok(Math.abs(turn - Math.PI / 2) < 1e-9 && Math.abs(lengthM - 50) < 1e-9);
  });
});

test('pylons stand where they are known, as high as they were measured', async () => {
  const { wires, pylons } = await around([[[0, -300, 0], [0, 0, 40], [0, 300]]], 60);
  assert.deepEqual(pylons.map(({ x, y, heightM }) => [x, y, heightM]), [[-300, 70, 60], [0, 100, 40]]);
  assert.deepEqual([...new Set(wires.map(({ heightM }) => heightM))], [40], 'a wire hangs from the lower of both');
});

test('without lines that are known, nothing is drawn', () => {
  assert.deepEqual(linesAround({ powerLines: null }, centre, heightAt, { x: 0, z: 0 }, 1000), { wires: [], pylons: [] });
  assert.deepEqual(linesAround(null, centre, heightAt, { x: 0, z: 0 }, 1000), { wires: [], pylons: [] });
});
