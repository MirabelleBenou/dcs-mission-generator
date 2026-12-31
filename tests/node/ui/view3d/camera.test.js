import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Camera } from '../../../../src/ui/view3d/camera.js';
import { Ground, Piece, TABLE_M, piecesUnder } from '../../../../src/ui/view3d/ground.js';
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

test('the hand never takes the eye under the ground, and the table is always around what one looks at', () => {
  const camera = cameraOn();
  for (let i = 0; i < 300; i++) {
    camera[['turn', 'slide'][i % 2]]((i * 37) % 200 - 60, (i * 53) % 160 - 110);
    camera.zoom(i % 3 ? 0.9 : 1.2, [300, 300]);
    const { eye, target } = camera.compute(0), { table } = hills;
    assert.deepEqual([table.x, table.z], [target[0], target[2]]);
    if (table.holds(eye[0], eye[2])) assert.ok(eye[1] >= hills.heightAt(eye[0], eye[2]) + 1.99);
  }
});

test('what slides stays under the finger, on hills as on flat ground, for five kilometres', () => {
  const flat = new Ground({ heightOf: () => 80, quality: () => 'fine' });
  for (const ground of [flat, hills]) {
    for (const closer of [1, 0.3, 0.06]) {
      const camera = new Camera({ ground, calm: () => true });
      camera.resize(1000, 600);
      camera.compute(0);
      camera.zoom(closer);
      camera.compute(0);
      for (let gone = 0; gone < 5000;) {
        const finger = [620, 330], from = camera.orbit.x, way = camera.ray(finger), metres = camera.hitGround(way);
        const spot = camera.frame.eye.map((value, axis) => value + metres * way[axis]);
        camera.grab(finger);
        for (let i = 1; i <= 20; i++) {
          camera.carry([finger[0] - 12 * i, finger[1] - 3 * i]);
          camera.compute(0);
          const [x, y] = camera.toScreen(spot);
          near(x, finger[0] - 12 * i, 0.1);
          near(y, finger[1] - 3 * i, 0.1);
        }
        gone += Math.abs(camera.orbit.x - from);
      }
    }
  }
});

test('a piece of ground that comes moves neither the eye nor the table', () => {
  const heightOf = (x, z) => 60 + 40 * Math.sin(x / 300) + 20 * Math.cos(z / 200), ground = new Ground({ heightOf, quality: () => 'fine' });
  const camera = new Camera({ ground, calm: () => true });
  camera.resize(1000, 600);
  camera.compute(0);
  while (camera.orbit.x < TABLE_M) {
    camera.slide(-60, 0);
    camera.compute(0);
  }
  const { eye, target, matrix } = camera.compute(0), { x, z } = ground.table;
  const spot = { x: 3375, z: 375 }, piece = new Piece(heightOf, [spot.x, spot.z]), before = ground.heightAt(spot.x + 60, spot.z + 60);
  piece.lower(ground.baseM);
  const { key } = piecesUnder(spot.x, spot.z, 1)[0];
  ground.pieces.set(key, piece);
  assert.notEqual(ground.heightAt(spot.x + 60, spot.z + 60), before, 'it is there');
  assert.deepEqual(camera.compute(0).eye, eye);
  assert.deepEqual(camera.frame.target, target);
  assert.deepEqual(camera.frame.matrix, matrix);
  assert.deepEqual([ground.table.x, ground.table.z], [x, z]);
});

test('words that come over the picture leave the ground where it is, and one goes on turning around the middle of the rest', () => {
  const camera = cameraOn(unitAt(200, 100)), spotAt = pixel => {
    const way = camera.ray(pixel), metres = camera.hitGround(way);
    return camera.frame.eye.map((value, axis) => value + metres * way[axis]);
  };
  camera.zoom(0.3);
  camera.compute(0);
  const middle = spotAt([500, 300]);
  camera.leave(60);
  camera.compute(0);
  [500, 300].forEach((value, i) => near(camera.toScreen(middle)[i], value, 0.1));
  const { target } = camera.frame;
  [500, 240].forEach((value, i) => near(camera.toScreen(target)[i], value, 0.1));
  camera.turn(200, 20);
  camera.compute(0);
  [500, 240].forEach((value, i) => near(camera.toScreen(target)[i], value, 0.1));
});

test('the whole table is in the picture, its middle in the middle of what the words leave', () => {
  for (const [size, lift] of [[[790, 590], 60], [[390, 690], 90], [[1024, 640], 0], [[740, 300], 20]]) {
    const camera = cameraOn(null, size);
    camera.lift = lift;
    camera.seeAll();
    const { target } = camera.compute(0), [x, y] = camera.toScreen(target);
    near(x, size[0] / 2);
    near(y, size[1] / 2 - lift);
    for (const [east, south] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const [across, down] = camera.toScreen([target[0] + east * TABLE_M / 2, target[1], target[2] + south * TABLE_M / 2]);
      assert.ok(across > 0 && across < size[0] && down > 0 && down < size[1], `${size}: ${across} ${down}`);
    }
  }
});

test('coming closer keeps the ground that is under the finger', () => {
  const camera = cameraOn(), finger = [640, 380], way = camera.ray(finger), { eye } = camera.frame, metres = camera.hitGround(way);
  const spot = eye.map((value, axis) => value + metres * way[axis]);
  for (let i = 0; i < 6; i++) {
    camera.zoom(0.9, finger);
    camera.compute(0);
  }
  const [x, y] = camera.toScreen(spot);
  near(x, finger[0], 0.1);
  near(y, finger[1], 0.1);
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
  const there = camera.compute(9001).eye;
  assert.ok(length(minus(there, after)) > 10);
  near(length(minus(camera.compute(9400).eye, there)), 0);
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
