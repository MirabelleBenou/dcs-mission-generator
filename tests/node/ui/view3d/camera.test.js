import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AHEAD_M, Camera } from '../../../../src/ui/view3d/camera.js';
import { Ground } from '../../../../src/ui/view3d/ground.js';
import { length, minus } from '../../../../src/ui/view3d/vectors.js';

const near = (a, b, within = 0.01) => assert.ok(Math.abs(a - b) <= within, `${a} is not ${b}`);
const hills = new Ground({ heightOf: (x, z) => 60 + 40 * Math.sin(x / 300) + 20 * Math.cos(z / 200), quality: () => 'fine' });
const unitAt = (x, z, above = 0) => {
  const groundY = hills.heightAt(x, z);
  return { x, z, y: groundY + above, groundY, turn: 1, flying: above > 0, shape: { heightM: 2.5, radiusM: 4 } };
};

function cameraOn(unit = null, [width, height, aside] = [1000, 600]) {
  const camera = new Camera({ ground: hills, calm: () => true });
  camera.resize(width, height, aside);
  camera.unit = unit;
  camera.compute(0);
  return camera;
}

test('a pixel and its direction are the way there and back', () => {
  for (const size of [[1000, 600], [390, 700], [800, 300, 150]]) {
    const camera = cameraOn(null, size);
    for (const pixel of [[100, 80], [300, 200], [size[0] - 20, size[1] - 30]]) {
      const way = camera.ray(pixel), spot = camera.frame.eye.map((value, axis) => value + 900 * way[axis]);
      const [x, y, ahead] = camera.toScreen(spot);
      near(x, pixel[0], 0.05);
      near(y, pixel[1], 0.05);
      assert.ok(ahead > 0);
    }
  }
});

test('what one looks at is in the middle, or in the middle of what the card leaves', () => {
  const unit = unitAt(400, -300);
  for (const aside of [0, 180]) {
    const camera = cameraOn(unit, [1000, 600, aside]);
    camera.seeUnits([unit]);
    const { target } = camera.compute(0), [x, y] = camera.toScreen(target);
    near(x, 500 + aside);
    near(y, 300);
  }
});

test('under a card, a group is seen whole in what is left of the picture, and a finger still finds the ground', () => {
  const group = [[0, 0], [150, 20], [-140, 60], [10, 160], [-30, -150]].map(([x, z]) => unitAt(400 + x, -300 + z));
  for (const [size, covered] of [[[390, 720], { top: 0, bottom: 0 }], [[390, 720], { top: 60, bottom: 300 }],
    [[390, 720], { top: 0, bottom: 420 }], [[844, 272, 202], { top: 56, bottom: 90 }]]) {
    const camera = cameraOn(null, size);
    camera.seeUnits(group, covered);
    camera.compute(0);
    for (const { x, y, z } of group) {
      const [across, down] = camera.toScreen([x, y, z]);
      assert.ok(across > 0 && across < size[0] && down > covered.top && down < size[1] - covered.bottom, `${size}: ${across} ${down}`);
    }
    const pixel = [200, 250], way = camera.ray(pixel);
    const spot = camera.frame.eye.map((value, axis) => value + camera.hitGround(way) * way[axis]);
    camera.toScreen(spot).slice(0, 2).forEach((value, i) => near(value, pixel[i], 0.5));
  }
});

test('from a unit, the eye is above it and looks along its heading; from a flight, it is at its altitude', () => {
  for (const above of [0, 1500]) {
    const unit = unitAt(100, 100, above), camera = cameraOn(unit);
    camera.seeFromUnit();
    const { eye, direction } = camera.compute(0);
    near(eye[1], unit.groundY + above + 2.5 + 3);
    near(Math.atan2(direction[0], -direction[2]), unit.turn);
  }
});

test('the hand never takes the eye under the ground, nor what it looks at further than the next table', () => {
  const camera = cameraOn();
  for (let i = 0; i < 300; i++) {
    camera[['turn', 'slide'][i % 2]]((i * 37) % 200 - 60, (i * 53) % 160 - 110);
    camera.zoom(i % 3 ? 0.9 : 1.2, [300, 300]);
    const { eye } = camera.compute(0), { x, z } = camera.orbit;
    assert.ok(Math.max(Math.abs(x), Math.abs(z)) <= 1500 + AHEAD_M + 1e-6);
    if (hills.table.holds(eye[0], eye[2])) assert.ok(eye[1] >= hills.heightAt(eye[0], eye[2]) + 1.99);
  }
});

test('what slides stays under the finger, on hills as on flat ground', () => {
  const flat = new Ground({ heightOf: () => 80, quality: () => 'fine' });
  for (const [ground, within] of [[flat, 0.01], [hills, 25]]) {
    const camera = new Camera({ ground, calm: () => true });
    camera.resize(1000, 600);
    camera.compute(0);
    camera.zoom(0.3);
    const { eye } = camera.compute(0), finger = [620, 400], way = camera.ray(finger), metres = camera.hitGround(way);
    const spot = eye.map((value, axis) => value + metres * way[axis]);
    for (let i = 1; i <= 10; i++) {
      camera.slide(-12, -9, [finger[0] - 12 * i, finger[1] - 9 * i]);
      camera.compute(0);
    }
    const [x, y] = camera.toScreen(spot);
    near(x, 500, within);
    near(y, 310, within);
  }
});

test('the table comes along once one has slid far enough, and nothing moves in the picture', () => {
  const camera = cameraOn(unitAt(0, 0)), heightOf = (x, z) => 60 + 40 * Math.sin(x / 300) + 20 * Math.cos(z / 200);
  assert.equal(camera.strayed(), null);
  camera.seeAll();
  assert.equal(camera.strayed(), null, 'seen whole, the table stays until a hand slides it');
  camera.compute(0);
  while (!camera.strayed()) {
    camera.slide(-40, 0);
    camera.compute(0);
  }
  const by = camera.strayed(), spot = [by.x + 100, hills.heightAt(by.x + 100, by.z - 50), by.z - 50], before = camera.toScreen(spot);
  assert.ok(by.x % 125 === 0 && by.z % 125 === 0 && Math.max(Math.abs(by.x), Math.abs(by.z)) >= 300);
  const next = new Ground({ heightOf: (x, z) => heightOf(x + by.x, z + by.z), quality: () => 'fine' });
  camera.changeTable(next, [-by.x, hills.baseM - next.baseM, -by.z]);
  camera.compute(0);
  const after = camera.toScreen([100, next.heightAt(100, -50), -50]);
  before.forEach((value, i) => near(after[i], value, 0.5));
  assert.equal(camera.strayed(), null);
});

test('coming closer keeps the ground that is under the finger', () => {
  const camera = cameraOn(), finger = [640, 380], way = camera.ray(finger), { eye } = camera.frame, metres = camera.hitGround(way);
  const spot = eye.map((value, axis) => value + metres * way[axis]);
  for (let i = 0; i < 6; i++) {
    camera.zoom(0.9, finger);
    camera.compute(0);
  }
  const [x, y] = camera.toScreen(spot);
  near(x, finger[0], 12);
  near(y, finger[1], 12);
});

test('a journey starts where the eye is and ends where it goes; a hand stops it', () => {
  const camera = new Camera({ ground: hills, calm: () => false }), unit = unitAt(500, 500);
  camera.resize(1000, 600);
  const before = camera.compute(0).eye;
  camera.go(() => camera.seeUnits([unit]), 1000, 500);
  near(length(minus(camera.compute(1000).eye, before)), 0);
  const middle = camera.compute(1250).eye, after = camera.compute(1500).eye;
  assert.ok(length(minus(middle, before)) > 10 && length(minus(middle, after)) > 10);
  assert.equal(camera.journey, null);
  near(length(minus(camera.compute(9000).eye, after)), 0);
  camera.go(() => camera.seeAll(), 9000, 500);
  camera.settle();
  near(length(minus(camera.compute(9001).eye, before)), 0);
});

test('from afar a unit is drawn twice its size at most, and at its size outdoors', () => {
  const unit = unitAt(0, 0), camera = cameraOn(unit);
  assert.equal(camera.growthOf(unit), 2);
  camera.seeUnits([unit]);
  camera.compute(0);
  assert.equal(camera.growthOf(unit), 1);
  camera.seeFromUnit();
  camera.compute(0);
  assert.equal(camera.growthOf(unit), 1);
});
