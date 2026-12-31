/** What DCS did with drawn missions, on 31 December 2026: each measure is held here as it was taken, on the map where it was. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startUpMinOf, timesOf } from '../../../src/core/session.js';
import { tasksAt } from '../../../src/core/views.js';
import { withClimb } from '../../../src/engine/climb.js';
import { seesAcross } from '../../../src/engine/contact.js';
import { draw } from '../../../src/engine/draw.js';
import { driveOf } from '../../../src/engine/drive.js';
import { sees } from '../../../src/engine/heights.js';
import { apply, blank, inSlot, orderWith, tables } from './mission_kit.js';
import { syria } from './syria.js';

/**
 * The one fight that DCS played for us, on 31 December 2026, near the coast of Syria: six M-1 stopped here, 2.7 km from seven T-72B, and
 * nobody fired for twelve minutes. A crest that our heights show, 2.3 to 2.7 m above the line from eye to eye, was forgiven.
 */
const PLAYED = {
  ours: [[-25269, 75908], [-25196, 75927], [-25244, 75968], [-25308, 75972], [-25020, 75830], [-25068, 75871]],
  theirs: [[-25690, 78555], [-25762, 78534], [-25713, 78494], [-25650, 78491], [-25940, 78629], [-25891, 78589], [-25828, 78586]],
};

test('two forces that DCS kept from seeing each other do not see each other here either', () => {
  const [ours, theirs] = [PLAYED.ours, PLAYED.theirs].map((places) => places.map(([x, y]) => ({ x, y })));
  assert.equal(ours.flatMap((a) => theirs.filter((b) => sees(syria, a, b))).length, 0);
});

test('a force across the fields is written faster than it has to go, a column on its road too: DCS holds neither speed', () => {
  const at = (followsRoads) => driveOf({ roads: { path: (a, b) => ({ points: [a, b] }) } },
    { route: [{ x: 0, y: 0 }, { x: 10000, y: 0, speedKmh: 36 }], followsRoads }).end.atS;
  assert.deepEqual([at(true), at(false)].map(Math.round), [1111, 1250]);
});

test('the engines of a flight take the time that DCS took, by type and by number; a plane does not go fast while it climbs', () => {
  const minutes = (type, count, category = 'helicopter') => startUpMinOf({ category, type, count });
  assert.deepEqual([minutes('Mi-24P', 2), minutes('Mi-24P', 4), minutes('Mi-8MT', 2), minutes('UH-1H', 1)], [10, 13, 16, 10]);
  assert.equal(minutes('F-4E-45MC', 2, 'plane'), 15);
  const points = [0, 30000, 60000, 90000, 60000, 0].map((x, i) => ({ x, y: 0, name: ['', 'WP1', 'IP', 'OBJ', 'WP4', 'BASE'][i] }));
  const flight = { category: 'plane', part: 'main', kmh: 760, route: { points, minutes: 14, minutesToObjective: 7 } };
  const { route } = withClimb(flight), pace = route.points.map((p) => p.kmh);
  assert.deepEqual([pace[1], pace[3], pace[4]], [570, undefined, undefined]);
  assert.ok(pace[2] > 570 && pace[2] < 760, 'it goes faster once it is up');
  const isLost = [route.minutes - 14, route.minutesToObjective - 7].every((lost) => Math.abs(lost - 1.25) < 0.05);
  assert.ok(isLost, 'five minutes, a quarter of it lost');
  assert.equal(withClimb({ ...flight, group: { route: [{ type: 'turningPoint' }] } }).route, flight.route, 'one that is up there stays so');
});

test('a support that the AI flies has its target, and hunts nothing far from its way; the players hunt as they like', () => {
  const flights = [{ type: 'Mi-24P', count: 4 }, { type: 'Mi-24P', count: 2, crew: 'ai', for: 0 }];
  const order = orderWith({ genre: 'interdiction', seed: 'T1', players: { flights } });
  const { operations } = draw(order, { terrain: syria, state: blank(), tables });
  const after = apply(blank(), operations, syria), tasks = (slot, i) => tasksAt(after, inSlot(after, slot)[0].id, i);
  const huntOf = (slot) => tasks(slot, 0).find(({ task }) => task === 'cas');
  assert.deepEqual([huntOf('flight1').params, huntOf('flight2').params, huntOf('flight2').auto], [{}, { maxDistanceKm: 2 }, true]);
  assert.ok([1, 2, 3].some((i) => tasks('flight2', i).some(({ task }) => task === 'attackGroup')));
});

test('the time of a way counts the climb at its own pace, on whose leg the flight waits for its hour', () => {
  const at = (x, etaS, speedKmh, timeLocked = false) => ({ x, y: 0, etaS, speedKmh, timeLocked, speedLocked: !timeLocked });
  const wayWith = (etaS) => timesOf([at(0, 0, 0, true), at(50000, etaS, 500, true), at(150000, etaS + 600, 600)]);
  assert.deepEqual(wayWith(1260), { flownMin: 16, groundMin: 15, airMin: 0 });
  // one that is as fast as its hour asks has the speed that DCS made of it: the next one says better how it flies, and what it waits
  assert.deepEqual(wayWith(360), { flownMin: 15, groundMin: 1, airMin: 0 });
});

test('on a front line, a place that a crest shuts in is left before anything is looked for there', () => {
  const line = { nearestTo: ({ x, y }) => ({ x: x + 5000, y }) }, place = { x: 0, y: 0 };
  const shut = (crestM) => ({ altitudeM: ({ x, y }) => (Math.abs(Math.hypot(x, y) - 700) < 100 ? crestM : 0) });
  assert.deepEqual([0, 5].map((crestM) => seesAcross({ terrain: shut(crestM), line }, place)), [true, false]);
});
