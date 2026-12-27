import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitBuilding, sheltersOf, supposedHeightM } from '../../../../src/ui/view3d/buildings.js';
import { Ground, HeightGrid } from '../../../../src/ui/view3d/ground.js';
import { hiddenBy } from '../../../../src/ui/view3d/sight.js';
import { clearTrees, hitTree, plantTrees } from '../../../../src/ui/view3d/trees.js';
import { minus, times, unit } from '../../../../src/ui/view3d/vectors.js';
import { tables } from '../../core/helpers.js';

const groundOf = heightOf => new Ground({ heightOf, quality: () => 'fine' });
const plain = groundOf(() => 0);
const wall = { x: 0, y: 0, z: -100, turn: Math.PI / 2, lengthM: 40, widthM: 10, heightM: 12 };      // across the way to the north
const eye = [0, 30, -1000], tank = [0, 2, 0];
const sees = (place, from = eye, target = tank) => hiddenBy(target, from, { ground: plain, buildings: [], trees: [], ...place });

test('nothing on the way: the unit is in sight', () => assert.equal(sees({}), null));

test('a building hides what is behind it, as high and as long as it is', () => {
  assert.equal(sees({ buildings: [wall] }), 'building');
  assert.equal(sees({ buildings: [{ ...wall, heightM: 3 }] }), null);              // the line passes at 4.8 m there
  assert.equal(sees({ buildings: [{ ...wall, x: 30 }] }), null);
  assert.equal(sees({ buildings: [{ ...wall, x: 30, lengthM: 80 }] }), 'building');
  assert.equal(sees({ buildings: [wall] }, [0, 30, 1000]), null);                  // it stands behind the unit
});

test('a crest hides, as soon as it is higher than the line', () => {
  const crest = height => groundOf((x, z) => (Math.abs(z + 500) < 60 ? height : 0));
  assert.equal(sees({ ground: crest(12) }), null);
  assert.equal(sees({ ground: crest(25) }), 'ground');
  assert.equal(sees({ ground: crest(25) }, eye, [0, 60, 0]), null);                // what flies is seen above it
});

test('a hill beyond the table hides as well', () => {
  const far = groundOf((x, z) => (z < -3000 && z > -3400 ? 80 : 0));
  assert.equal(sees({ ground: far }, [0, 30, -4500]), 'ground');
});

test('trees hide last, and only when the line goes through a crown', () => {
  const tree = { x: 0, z: -50, radiusM: 8, heightM: 9, tint: 0 };
  assert.equal(sees({ trees: [tree] }), 'trees');
  assert.equal(sees({ trees: [{ ...tree, x: 9 }] }), null);
  assert.equal(sees({ trees: [{ ...tree, z: -700 }] }), null);                     // the line is 21 m up there
  assert.equal(sees({ trees: [tree], buildings: [wall] }), 'building');
});

test('the building that a line meets is the first one, and the distance is that of its wall', () => {
  const behind = { ...wall, z: -300 }, from = [0, 5, -900];
  const { metres, building } = hitBuilding([wall, behind], from, [0, 0, 1], 5000);
  assert.equal(building, behind);
  assert.ok(Math.abs(metres - 595) < 1e-6);
  // against a walk by steps of 10 cm, from any side
  for (let i = 0; i < 40; i++) {
    const start = [300 * Math.cos(i), 40, 300 * Math.sin(i)], way = unit(minus([(i % 7) * 4 - 12, 4, -100 + (i % 5) * 3 - 6], start));
    const turned = { ...wall, turn: i }, found = hitBuilding([turned], start, way, 1000);
    const inside = metre => {
      const [x, y, z] = minus(start, times(way, -metre)), across = x * Math.cos(i) + (z + 100) * Math.sin(i);
      const along = (z + 100) * Math.cos(i) - x * Math.sin(i);
      return y > -12 && y < 12 && Math.abs(across) < 5 && Math.abs(along) < 20;
    };
    let walked = 0;
    while (walked < 1000 && !inside(walked)) walked += 0.1;
    assert.ok(found.building ? Math.abs(found.metres - walked) < 0.2 : walked >= 999, `${i}: ${found.metres}, ${walked}`);
  }
});

test('the height of a building is that of the kind with the closest footprint', () => {
  const { scenery } = tables.unitSizes;
  for (const { footprintM, heightM } of scenery) assert.equal(supposedHeightM(scenery, ...footprintM), heightM);
  assert.ok(supposedHeightM(scenery, 54, 20) > supposedHeightM(scenery, 36, 16), 'a hotel is higher than a hall');
});

test('two sheltered stands side by side are under one roof, along the line that joins them', () => {
  const stand = (x, y) => ({ x, y, heightM: 8 });
  const [pair, alone, ...rest] = sheltersOf([stand(0, 0), stand(300, 0), stand(0, 30)]);
  assert.deepEqual([pair.x, pair.y, pair.headingDeg, pair.lengthM], [0, 15, 90, 70]);
  assert.deepEqual([alone.x, alone.y], [300, 0]);
  assert.equal(rest.length, 0);
});

test('the same woods always have the same trees, inside them, and none over a unit', () => {
  const isWood = (x, z) => x > 0 && z < 0, trees = plantTrees(isWood, 1000);
  assert.ok(trees.length > 500);
  assert.deepEqual(plantTrees(isWood, 1000), trees);
  assert.ok(trees.every(({ x, z }) => isWood(x, z)));
  const vehicle = { x: 200, z: -200, flying: false, shape: { radiusM: 4 } }, left = clearTrees(trees, [vehicle]);
  assert.ok(left.length < trees.length);
  assert.ok(left.every(({ x, z, radiusM }) => Math.hypot(x - 200, z + 200) >= radiusM + 4));
  assert.equal(clearTrees(trees, [{ ...vehicle, flying: true }]).length, trees.length);
  assert.equal(hitTree([], plain, [0, 1, 0], [0, 0, 1], 10), false);
});

test('a grid gives its own points back', () => {
  const grid = new HeightGrid(100, 25, (x, z) => x + 2 * z);
  for (const [x, z] of [[-50, -50], [0, 25], [25, -25], [10, 10], [-12, 31]]) assert.ok(Math.abs(grid.at(x, z) - x - 2 * z) < 0.1);
});
