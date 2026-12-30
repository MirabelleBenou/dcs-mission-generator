/** The flight that an escort was for finds no room on its base: the draw goes on, and says who stays behind. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { standsFor } from '../../../src/core/stands.js';
import { draw } from '../../../src/engine/draw.js';
import { groups } from '../../../src/core/views.js';
import { apply, blank, orderWith, tables } from './mission_kit.js';
import { terrain } from './theatre.js';

const GENRES = ['strike', 'support', 'interdiction', 'airDefence'];

test('an escort whose flight has no stand keeps the sky, and the draw says which flight is left out', () => {
  let alone = 0;
  const stands = ({ id }) => standsFor({ state: blank(), terrain, tables }, id, 'plane', 'F-16C_50').length;
  terrain.airfields.filter((one) => stands(one) < 4).forEach(({ id: airfieldId }, i) => {
    const main = { type: 'F-16C_50', count: 4, airfieldId };
    const order = orderWith({ seed: `alone${i}`, genre: GENRES[i % 4], period: 'modern', sessionMin: 90,
      players: { flights: [main, { type: 'F-4E-45MC', count: 2, crew: 'ai', role: 'escort' }] } });
    // not through the judge of the genres: it takes every flight that is left for one that goes to the objective
    const state = blank(), result = draw(order, { terrain, state, tables, tries: {} });
    const left = result.refused.find(({ code }) => code === 'NO_STAND');
    assert.ok(result.operations.length || result.refused.length, `${i}: nothing is drawn, and nothing is said`);
    if (!result.summary || left?.params.count !== main.count) return;
    const ours = groups(apply(state, result.operations, terrain))
      .filter(({ side, meta }) => side === order.side && meta?.role === 'flight');
    assert.deepEqual(ours.map(({ task, players }) => [task, players]), [['CAP', 0]], `${i}`);
    alone++;
  });
  assert.ok(alone > 1, `${alone}`);
});
