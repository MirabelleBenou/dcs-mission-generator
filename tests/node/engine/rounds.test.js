/** What the page moves in a mission of the generator: a patrol goes with its way, a convoy still goes where it was going. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NEAR_ROAD_M } from '../../../src/core/route.js';
import { createStore } from '../../../src/core/store.js';
import { groupById, groups } from '../../../src/core/views.js';
import { distance, offset } from '../../../src/core/geo.js';
import { EVERYTHING, blank, orderWith, play, tables } from './mission_kit.js';
import { terrain as syria } from './theatre.js';

const DRAWS = 20;
const PLACES = [1500, 2500, 800].flatMap((metres) => Array.from({ length: 24 }, (_, i) => [i * 15, metres]));

test(`in ${DRAWS} draws, every patrol that is moved takes its way with it, and no convoy does`, () => {
  const seen = { patrols: 0, elsewhere: 0, convoys: 0 };
  for (let i = 1; i <= DRAWS; i++) {
    const { after } = play(orderWith({ seed: `BOUCLE-${i}`, extras: EVERYTHING }), syria, blank());
    const store = createStore(after, { terrain: syria, tables }),
      says = ({ meta }, code) => meta?.why?.some((reason) => reason.code === code);
    for (const { id, route, meta, ...group } of groups(after)) {
      const isPatrol = says({ meta }, 'BACK_AND_FORTH');
      if (!isPatrol && !says({ meta }, 'DRIVES_TO_OBJECTIVE')) continue;
      // where a hand could put it: across country in some direction, or else a little further along
      const [deg, byDistanceM] = PLACES.find(([byBearingDeg, metres]) =>
        store.run('move_objects', { refs: [{ kind: 'group', id }], byBearingDeg, byDistanceM: metres, route: 'loop' }).ok) ?? [];
      assert.notEqual(deg, undefined, `${group.name}, draw ${i}, has nowhere to go`);
      const now = groupById(store.state, id).route;
      assert.ok(distance(now[0], offset(route[0], deg, byDistanceM)) < 1);
      if (isPatrol) {
        const behind = now.findIndex((point, k) => distance(point, offset(route[k], deg, byDistanceM)) >= NEAR_ROAD_M);
        assert.equal(behind, -1, `${group.name}, draw ${i}: point ${behind} stayed behind`);
        seen.patrols += 1;
        if (distance(route[0], route.at(-1)) > 300) seen.elsewhere += 1;
      } else {
        const placesOf = (points) => points.slice(1).map(({ x, y }) => [x, y]);
        assert.deepEqual(placesOf(now), placesOf(route), `${group.name}, draw ${i}`);
        seen.convoys += 1;
      }
      store.undo();
    }
  }
  assert.ok(seen.patrols && seen.elsewhere && seen.convoys, JSON.stringify(seen));
});
