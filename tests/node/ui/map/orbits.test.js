import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blankMission } from '../../../../src/core/blank.js';
import { along, distance } from '../../../../src/core/geo.js';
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

test('a racetrack goes round the two points, a circle round one', () => {
  const [oval] = flight({ pattern: 'raceTrack', altM: 6000, speedKmh: 700 });
  const fromLeg = oval.map(point => Math.min(...along(A, B, 100).map(place => distance(place, point))));
  assert.ok(Math.max(...fromLeg) - Math.min(...fromLeg) < 5, 'as wide everywhere');
  assert.ok(fromLeg[0] > 3000 && fromLeg[0] < 12000, `${fromLeg[0]} m at 700 km/h`);
  const [ring] = flight({ pattern: 'circle', altM: 6000, speedKmh: 700 });
  assert.ok(ring.every(point => Math.abs(distance(point, A) - fromLeg[0]) < 5));
});

test('faster is wider; a flight that goes round nowhere has nothing, nor has a task that is out of use', () => {
  const [slow, fast] = [400, 800].map(speedKmh => distance(flight({ pattern: 'circle', altM: 6000, speedKmh })[0][0], A));
  assert.ok(Math.abs(fast / slow - 4) < 0.01);
  assert.deepEqual(flight(), []);
  assert.deepEqual(flight({ pattern: 'circle', altM: 6000, speedKmh: 700, enabled: false }), []);
});
