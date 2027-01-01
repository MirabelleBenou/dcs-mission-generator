import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blankMission } from '../../../../src/core/blank.js';
import { distance, headingTo, offset } from '../../../../src/core/geo.js';
import { createStore } from '../../../../src/core/store.js';
import { loadTables } from '../../../../src/core/tables.js';
import { groupById } from '../../../../src/core/views.js';
import { orbitsOf } from '../../../../src/ui/map/orbits.js';

const [A, B] = [{ x: 0, y: 0 }, { x: 10000, y: 30000 }];

/** A flight that is told these orbits at its second point, A; the next one is B. */
function flight(...orbits) {
  const store = createStore(blankMission(loadTables()), { tables: loadTables() });
  const run = (op, input) => {
    const done = store.run(op, input);
    assert.ok(done.ok, JSON.stringify(done.error));
    return done;
  };
  const route = [{ pos: A, altM: 6000, speedKmh: 700 }, { pos: B, altM: 6000, speedKmh: 700 }];
  const { groupId } = run('add_flight', { side: 'blue', country: 'USA', type: 'F-4E-45MC', count: 2, role: 'cap', player: false,
    start: 'air', pos: { x: -60000, y: 0 }, route });
  for (const { enabled = true, ...params } of orbits) run('add_task', { groupId, index: 1, task: 'orbit', params, enabled });
  return orbitsOf(store.state, groupById(store.state, groupId));
}

const between = (a, b, share) => ({ x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share });

/** From a place to the straight line between two others. */
function distanceToLeg(place, a, b) {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const share = Math.min(1, Math.max(0, ((place.x - a.x) * dx + (place.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return distance(place, { x: a.x + dx * share, y: a.y + dy * share });
}

test('a racetrack goes by the two points, a circle round one', () => {
  const [oval] = flight({ pattern: 'raceTrack', altM: 6000, speedKmh: 700 });
  const [ring] = flight({ pattern: 'circle', altM: 6000, speedKmh: 700 }), radiusM = distance(ring[0], A);
  assert.ok(ring.every(point => Math.abs(distance(point, A) - radiusM) < 5));
  // it flies from A to B on the line between them, and comes back on its left: a KC-135 at 727 km/h did so 15.4 km away
  const middle = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 }, heading = headingTo(A, B) - 90;
  const centres = Array.from({ length: 101 }, (_, i) => between(A, B, i / 100)).map(place => offset(place, heading, radiusM));
  const fromMiddle = oval.map(point => Math.min(...centres.map(place => distance(place, point))));
  assert.ok(Math.max(...fromMiddle) - Math.min(...fromMiddle) < 5, 'as wide everywhere');
  assert.ok(Math.abs(2 * radiusM - 15400 * 700 / 727) < 500, `${2 * radiusM} m wide at 700 km/h`);
  const isOn = place => oval.some((point, i) => distanceToLeg(place, point, oval[(i + 1) % oval.length]) < 5);
  assert.ok(isOn(middle) && isOn(offset(middle, heading, 2 * radiusM)) && !isOn(offset(middle, heading + 180, 2 * radiusM)));
});

test('faster is wider; a flight that goes round nowhere has nothing, nor has a task that is out of use', () => {
  const [slow, fast] = [400, 800].map(speedKmh => distance(flight({ pattern: 'circle', altM: 6000, speedKmh })[0][0], A));
  assert.ok(Math.abs(fast / slow - 2) < 0.01, 'it turns in the same time at any speed');
  assert.deepEqual(flight(), []);
  assert.deepEqual(flight({ pattern: 'circle', altM: 6000, speedKmh: 700, enabled: false }), []);
});
