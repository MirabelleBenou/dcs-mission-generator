import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ON_ROAD } from '../../../src/core/kinds.js';
import { get } from '../../../src/core/lua.js';
import { openMiz } from '../../../src/core/miz.js';
import { openTerrain } from '../../../src/terrain/terrain.js';
import { bytesOf, filesUnder } from './helpers.js';

const directory = process.env.MG_PRIVATE_MISSIONS;

/** The numbered entries of a Lua table, in their order. */
function listOf(table) {
  const out = [];
  for (let i = 1; table && get(table, i) !== undefined; i++) out.push(get(table, i));
  return out;
}

/**
 * The ways that DCS found itself and stored, for the legs that go by the road from end to end: `spans`, one by point of a ground group, a
 * list of points. A leg across country is a straight line there, and says nothing of any road.
 */
function storedWays(root) {
  const countries = ['blue', 'red', 'neutrals'].flatMap((side) => listOf(get(root, 'coalition', side, 'country')));
  return countries.flatMap((country) => listOf(get(country, 'vehicle', 'group'))).flatMap((group) => {
    const points = listOf(get(group, 'route', 'points'));
    return listOf(get(group, 'route', 'spans'))
      .filter((_, i) => [points[i], points[i + 1]].every((point) => point && get(point, 'action') === ON_ROAD))
      .map((span) => listOf(span).map((point) => ({ x: get(point, 'x'), y: get(point, 'y') })));
  });
}

test('the ways stored by DCS for the legs by the road lie on our roads where all of them are known', { skip: !directory }, async (t) => {
  const index = JSON.parse(new TextDecoder().decode(bytesOf('data/terrain/index.json')));
  const terrain = await openTerrain(bytesOf(`data/terrain/${index.Syria.file}`));
  const seen = new Set();
  let metres = 0;
  let close = 0;
  for (const path of filesUnder(directory, '.miz')) {
    const { docs: { mission: { root } } } = await openMiz(new Uint8Array(readFileSync(path)));
    if (get(root, 'theatre') !== 'Syria') continue;
    for (const way of storedWays(root)) {
      for (let i = 1; i < way.length; i++) {
        const [p, q] = [way[i - 1], way[i]];
        const middle = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
        const key = `${middle.x.toFixed()} ${middle.y.toFixed()}`;
        const length = Math.hypot(p.x - q.x, p.y - q.y);
        if (length < 1 || seen.has(key) || terrain.roads.coverage(middle) !== 'fine') continue;
        seen.add(key);
        metres += length;
        if (terrain.roads.nearest(middle, 10)) close += length;
      }
    }
  }
  if (!metres) return t.skip('no stored way in a fine zone');
  t.diagnostic(`${(metres / 1000).toFixed(1)} km, ${((100 * close) / metres).toFixed(1)} % within 10 m of our roads`);
  assert.ok(close / metres > 0.97);
});
