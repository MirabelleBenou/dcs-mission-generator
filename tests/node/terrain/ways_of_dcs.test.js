/**
 * Ten ways that DCS World 2.9.32 found by itself between the stops of a column (`land.findPathOnRoads`), on 31 December 2026: ours are the
 * same. On two of them, both in Germany, DCS does not take two turns that lead to a motorway, and nothing that we have read says so: there
 * our way is 6 % shorter (`isApart`). Whoever finds why takes that mark away.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openTerrain } from '../../../src/terrain/terrain.js';
import { bytesOf } from './helpers.js';

const read = (path) => JSON.parse(new TextDecoder().decode(bytesOf(path)));
const index = read('data/terrain/index.json'), ways = read('tests/fixtures/terrain/ways_of_dcs.json');
const place = ([x, y]) => ({ x, y });

/** How far a point is from a line. */
function awayM([x, y], line) {
  let leastM = Infinity;
  line.slice(1).forEach((b, i) => {
    const a = line[i], [north, east] = [b.x - a.x, b.y - a.y], square = north ** 2 + east ** 2;
    const share = square ? Math.min(1, Math.max(0, ((x - a.x) * north + (y - a.y) * east) / square)) : 0;
    leastM = Math.min(leastM, Math.hypot(x - a.x - share * north, y - a.y - share * east));
  });
  return leastM;
}

for (const theatre of new Set(ways.map((way) => way.theatre))) {
  test(`${theatre}: the way of a column is the one that DCS finds`, async () => {
    const { roads } = await openTerrain(bytesOf(`data/terrain/${index[theatre].file}`));
    for (const { stops, lengthM, points, isApart } of ways.filter((way) => way.theatre === theatre)) {
      const legs = stops.slice(1).map((to, i) => roads.path(place(stops[i]), place(to)));
      const sumM = legs.reduce((sum, leg) => sum + leg.lengthM, 0);
      const furthestM = Math.max(...points.map((point) => Math.min(...legs.map((leg) => awayM(point, leg.points)))));
      if (isApart) assert.ok(sumM < lengthM && sumM > 0.93 * lengthM, `${Math.round(sumM)} m for ${lengthM}`);
      else assert.ok(Math.abs(sumM / lengthM - 1) < 0.01 && furthestM < 10, `${Math.round(sumM)} m for ${lengthM}, ${furthestM} m apart`);
    }
  });
}
