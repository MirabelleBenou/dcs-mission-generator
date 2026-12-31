/** What a map has besides fields and roads: tracks that trains run on, and edges where DCS has bare ground. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groups } from '../../../src/core/views.js';
import { draw } from '../../../src/engine/draw.js';
import { GENRES } from '../../../src/engine/genres.js';
import { RAIL_CLEARANCE_M, isNearRail } from '../../../src/engine/rails.js';
import { flatland } from './flatland.js';
import { EVERYTHING, blank, orderWith, play, tables } from './mission_kit.js';
import { terrain } from './theatre.js';

const SEEDS = Array.from({ length: 6 }, (_, i) => `edge${i}`);
/** An aircraft on its stand is where the map has it. */
const onGround = (state, { ground }) => groups(state).filter((g) => ['vehicle', 'static'].includes(g.category)).flatMap((g) => g.units)
  .filter((u) => ground(u) !== 'airfield');
const kindsOf = Object.entries(GENRES).flatMap(([genre, { kinds }]) => kinds.map((kind) => ({ genre, kind })));

test('a railway is near on both sides of a track and at its end, and not further', () => {
  const railways = [[{ x: 990, y: 0 }, { x: 990, y: 5000 }, { x: 3000, y: 5000 }]], map = { railways };
  const near = [[990, 2500], [1004, 2500], [976, 10], [2000, 5014], [3010, 5000]];
  const away = [[1006, 2500], [974, 10], [2000, 5016], [3016, 5000], [990, -20]];
  [...near, ...away].forEach(([x, y], i) => assert.equal(isNearRail(map, { x, y }), i < near.length, `${x} ${y}`));
  assert.ok(isNearRail(map, { x: 1030, y: 2500 }, 50));
  assert.ok(!isNearRail({}, { x: 0, y: 0 }), 'a map without any');
});

test('nobody whom the draw places on the ground stands on a railway', () => {
  // a track every 150 m, from one edge of the country to the other: without the rule, one unit in five is on one
  const railways = Array.from({ length: 2600 }, (_, i) => -195000 + i * 150).map((y) => [{ x: -190000, y }, { x: 190000, y }]);
  const map = { ...flatland, railways };
  const drawn = [map, terrain].flatMap((one) => kindsOf.flatMap(({ genre, kind }) => {
    const { result, after } = play(orderWith({ genre, seed: 'rail', objective: { kind }, extras: EVERYTHING }), one);
    const units = result.summary ? onGround(after, { ground: (p) => one.ground(p) }) : [];
    units.forEach((u) => (
      assert.ok(!isNearRail(one, u, RAIL_CLEARANCE_M - 0.1), `${genre} ${kind}: ${u.type} at ${u.x}, ${u.y}`)));
    return units;
  }));
  assert.ok(drawn.length > 300, `${drawn.length} units`);
});

test('no objective is drawn where the map has no road that we know, and somebody who asks for one there is told why', () => {
  const coverage = (p) => (p.x > 60000 ? 'none' : flatland.roads.coverage(p));
  const map = { ...flatland, roads: { ...flatland.roads, coverage } };
  const asks = (seed, near) => draw(orderWith({ seed, sessionMin: 180, objective: { near } }), { terrain: map, state: blank(), tables });
  for (const seed of SEEDS) {
    for (const { genre, kind } of kindsOf) {
      const { summary } = draw(orderWith({ genre, seed, objective: { kind } }), { terrain: map, state: blank(), tables });
      assert.ok(!summary || (summary.objective.x <= 60000 && summary.network !== 'none'), `${genre} ${kind} ${seed}`);
    }
    assert.deepEqual(asks(seed, { x: 110000, y: 20000 }).refused, [{ role: 'objective', code: 'NO_ROADS_HERE' }]);
    // at the edge of the bare ground, the nearest place this side of it is taken, and it is said how far that is
    const { summary, refused } = asks(seed, { x: 64000, y: 20000 });
    assert.ok(summary.objective.x <= 60000 && refused.some(({ code }) => code === 'FAR_FROM_ASKED'));
  }
});

test('on this map, every objective is where roads are known', () => {
  for (const seed of SEEDS) for (const { genre, kind } of kindsOf) {
    const { summary } = draw(orderWith({ genre, seed, objective: { kind } }), { terrain, state: blank(), tables });
    assert.notEqual(summary?.network, 'none', `${genre} ${kind} ${seed}`);
  }
});
