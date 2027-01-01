/**
 * Ten ways that DCS World 2.9.32 found by itself between the stops of a column (`land.findPathOnRoads`), on 31 December 2026: ours are the
 * same. Then the lengths of 290 others between places drawn at random, asked of DCS on 1 January 2027, null where it finds no way.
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
    for (const { stops, lengthM, points } of ways.filter((way) => way.theatre === theatre)) {
      const legs = stops.slice(1).map((to, i) => roads.path(place(stops[i]), place(to)));
      const sumM = legs.reduce((sum, leg) => sum + leg.lengthM, 0);
      const furthestM = Math.max(...points.map((point) => Math.min(...legs.map((leg) => awayM(point, leg.points)))));
      assert.ok(Math.abs(sumM / lengthM - 1) < 0.01 && furthestM < 10, `${Math.round(sumM)} m for ${lengthM}, ${furthestM} m apart`);
    }
  });
}

/** Six ways of Germany where DCS knows a shorter one than we do, in 223: nobody has found why. */
const LONGER = { Syria: 0, GermanyCW: 6, Caucasus: 0 };
const lengths = read('tests/fixtures/terrain/lengths_of_dcs.json');

for (const theatre of Object.keys(LONGER)) {
  test(`${theatre}: a way is as long as that of DCS, never shorter, and it is said where DCS finds none`, async () => {
    const { roads } = await openTerrain(bytesOf(`data/terrain/${index[theatre].file}`));
    let longer = 0;
    for (const [, fromX, fromY, toX, toY, lengthM] of lengths.filter(([of]) => of === theatre)) {
      const way = roads.path({ x: fromX, y: fromY }, { x: toX, y: toY }), asked = `${fromX}, ${fromY} to ${toX}, ${toY}`;
      assert.equal(way === null || way.isElsewhere === true, lengthM === null, asked);
      if (lengthM === null) continue;
      assert.ok(way.lengthM > 0.99 * lengthM, `${asked}: ${Math.round(way.lengthM)} m for ${lengthM}`);
      if (way.lengthM > 1.01 * lengthM) longer++;
    }
    assert.ok(longer <= LONGER[theatre], `${longer} are longer`);
  });
}
