/** The first year that the page offers for a draw: each genre has an enemy then, whatever the side, and not before. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { draw } from '../../../src/engine/draw.js';
import { GENRES } from '../../../src/engine/genres.js';
import { FIRST_YEAR } from '../../../src/engine/order.js';
import { blank, orderWith, tables } from './mission_kit.js';
import { terrain } from './theatre.js';

/** Men are taken by who has room for them. */
const typeFor = (genre) => (genre === 'transport' ? 'UH-1H' : 'F-5E-3');
const drawnIn = (year) => Object.keys(GENRES).flatMap((genre) => ['blue', 'red'].map((side) => {
  const flights = [{ type: typeFor(genre), count: 2 }];
  const order = orderWith({ genre, side, date: `${year}-06-06`, seed: 'first', players: { flights } });
  const { summary, refused } = draw(order, { terrain, state: blank(), tables, tries: {} });
  return summary ? 'drawn' : refused[0].code;
}));

test(`every genre finds its enemy from ${FIRST_YEAR} on, for both sides, and not the year before`, () => {
  assert.deepEqual([...new Set(drawnIn(FIRST_YEAR))], ['drawn']);
  assert.ok(drawnIn(FIRST_YEAR - 1).includes('NOT_IN_SERVICE'));
});
