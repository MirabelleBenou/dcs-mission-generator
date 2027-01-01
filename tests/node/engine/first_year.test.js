/** The first year that the page offers for a draw: each genre has an enemy then, whatever the side, and not before. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groups } from '../../../src/core/views.js';
import { draw } from '../../../src/engine/draw.js';
import { GENRES } from '../../../src/engine/genres.js';
import { FIRST_YEAR } from '../../../src/engine/order.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { storyOf } from '../../../src/export/story.js';
import { EVERYTHING, apply, blank, orderWith, tables } from './mission_kit.js';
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

/** What the page and the briefing promise of a draw: both read the same story. */
function promised(operations) {
  const state = apply(blank(), operations, terrain), story = storyOf(state, groups(state), state.meta.generator.order.side);
  const said = writeBriefing(state, { lang: 'fr', tables, terrain }).sections
    .some(({ lines }) => lines.some(({ key }) => key.endsWith('objective.success')));
  assert.equal(said, Boolean(story && !story.nobody), 'the page and the briefing agree');
  return said;
}

test('a year that the catalogue has nothing for says that once, and promises what there is to destroy', () => {
  for (const side of ['blue', 'red']) {
    const order = orderWith({ side, date: '1944-06-07', seed: 'first', extras: { fighters: true, patrols: true, friendly: true },
      players: { flights: [{ type: 'F-5E-3', count: 2 }] } });
    const { summary, refused, operations } = draw(order, { terrain, state: blank(), tables, tries: {} });
    assert.deepEqual(refused.map(({ code }) => code).filter((code) => code !== 'DATE_OUT_OF_PERIOD' && code !== 'AIRCRAFT_TOO_RECENT'),
      ['NOTHING_IN_CATALOGUE']);
    // a bridge or a building is there to be destroyed; a bare runway is not counted by DCS
    assert.deepEqual([promised(operations), summary.unspent.points], [summary.kind !== 'runway', 0]);
  }
});

const born = (type) => (tables.serviceYears.vehicles[type] ?? tables.serviceYears.aircraft[type])?.[0];
/** What a draw puts against the players and beside them, their flights apart. */
const placed = (operations) => operations.flatMap(({ op, input }) => (op === 'add_static' ? [input.type]
  : op === 'add_group' ? input.units.map(({ type }) => type) : []));

test('before anything is in the catalogue, no draw of any genre puts a unit born later, not even on an airfield', () => {
  for (const genre of Object.keys(GENRES)) for (const side of ['blue', 'red']) {
    const order = orderWith({ genre, side, date: '1944-06-07', seed: 'first', extras: EVERYTHING,
      objective: { kind: genre === 'strike' ? 'runway' : 'any' }, players: { flights: [{ type: 'F-5E-3', count: 2 }] } });
    const { operations, summary, refused } = draw(order, { terrain, state: blank(), tables, tries: {} });
    assert.deepEqual(placed(operations).filter((type) => born(type) > 1944), [], `${genre} ${side}`);
    if (genre !== 'strike') continue;
    assert.ok(summary, JSON.stringify(refused));
    assert.deepEqual(placed(operations), []);
    assert.deepEqual([promised(operations), summary.objective.why.some(({ code }) => code === 'RUNWAY_NOT_COUNTED')], [false, false]);
  }
});

test('from 1940 to 1960, page and briefing agree, and no budget is said to be spent while points are left', () => {
  const genres = Object.keys(GENRES);
  for (const [first, last] of [[1940, 1949], [1950, 1959], [1960, 1960]]) for (let i = 0; i < 20; i++) {
    const year = first + (i * 3) % (last - first + 1);
    const order = orderWith({ genre: i % 2 ? genres[i % genres.length] : 'strike', side: i % 4 < 2 ? 'blue' : 'red',
      date: `${year}-06-06`, seed: `D${i}`, extras: EVERYTHING, players: { flights: [{ type: 'F-5E-3', count: 2 }] } });
    const { operations, summary, refused } = draw(order, { terrain, state: blank(), tables, tries: {} });
    if (!summary) continue;
    promised(operations);
    assert.ok(!(summary.unspent.points && refused.some(({ code }) => code === 'BUDGET_SPENT')), `${year} D${i}`);
    if (summary.unspent.code !== 'ENOUGH_UNITS') assert.equal(summary.unspent.points, 0, `${year} D${i}`);
  }
});
