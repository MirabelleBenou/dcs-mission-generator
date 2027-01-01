/** The first year that the page offers for a draw: each genre has an enemy then, whatever the side, and not before. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { draw } from '../../../src/engine/draw.js';
import { GENRES } from '../../../src/engine/genres.js';
import { FIRST_YEAR } from '../../../src/engine/order.js';
import { blank, orderWith, tables } from './mission_kit.js';
import { terrain } from './theatre.js';

const drawnIn = (year) => Object.keys(GENRES).flatMap((genre) => ['blue', 'red'].map((side) => {
  const order = orderWith({ genre, side, date: `${year}-06-06`, seed: 'first', players: { flights: [{ type: 'F-5E-3', count: 2 }] } });
  const { summary, refused } = draw(order, { terrain, state: blank(), tables, tries: {} });
  return summary ? 'drawn' : refused[0].code;
}));

test(`every genre finds its enemy from ${FIRST_YEAR} on, for both sides, and not the year before`, () => {
  assert.deepEqual([...new Set(drawnIn(FIRST_YEAR))], ['drawn']);
  assert.ok(drawnIn(FIRST_YEAR - 1).includes('NOT_IN_SERVICE'));
});

test('a year that the catalogue has nothing for says that once, and promises no destruction', () => {
  for (const side of ['blue', 'red']) {
    const order = orderWith({ side, date: '1944-06-07', seed: 'first', extras: { fighters: true, patrols: true, friendly: true },
      players: { flights: [{ type: 'F-5E-3', count: 2 }] } });
    const { summary, refused, operations } = draw(order, { terrain, state: blank(), tables, tries: {} });
    // an airfield is furnished all the same: what stands on it may be destroyed
    const stands = operations.some(({ op }) => ['add_static', 'add_group'].includes(op));
    assert.deepEqual(refused.map(({ code }) => code).filter((code) => code !== 'DATE_OUT_OF_PERIOD' && code !== 'AIRCRAFT_TOO_RECENT'),
      ['NOTHING_IN_CATALOGUE']);
    assert.deepEqual([Boolean(summary.success.nobody), summary.unspent.points], [!stands, 0]);
  }
});
