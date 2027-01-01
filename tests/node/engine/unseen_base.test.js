/** An airfield that the game has and that the tiles do not show: the draw sends nobody from there, and says so when it is asked. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groups } from '../../../src/core/views.js';
import { draw } from '../../../src/engine/draw.js';
import { GENRES } from '../../../src/engine/genres.js';
import { blank, orderWith, play, tables } from './mission_kit.js';
import { largeBases, terrain as map, withAirfields } from './theatre.js';

/** All the large airfields but the last three: those are left for the draws. */
const unseen = new Set(largeBases.slice(0, -3).map(({ id }) => id));
const terrain = withAirfields((a) => (unseen.has(a.id) ? { ...a, isUnseen: true } : a));
const orderOf = (seed, flight, more = {}) => orderWith({ seed, players: { flights: [{ type: 'Mi-24P', count: 2, ...flight }] }, ...more });

test('a base that the map does not show is refused by its name', () => {
  const [{ id, name }] = largeBases;
  const { refused } = draw(orderOf('unseen', { airfieldId: id }), { terrain, state: blank(), tables, tries: {} });
  assert.deepEqual(refused.map(({ code, params }) => [code, params?.base]), [['BASE_UNSEEN', name]]);
  const { after, result } = play(orderOf('unseen', { airfieldId: id }), map);
  assert.ok(!result.refused.some(({ code }) => code === 'BASE_UNSEEN'), 'and not on a map that shows it');
  assert.equal(groups(after).find(({ players }) => players > 0).route[0].airbaseId, id);
});

test('no flight leaves from there by itself, near it or from anywhere', () => {
  for (const [i, genre] of [...Object.keys(GENRES), ...Object.keys(GENRES)].entries()) for (const type of ['Mi-24P', 'F-4E-45MC']) {
    const { x, y } = largeBases[i % unseen.size], near = { x: Math.round(x) + 20000, y: Math.round(y) };
    const { after } = play(orderOf(`from${i}`, { type }, { genre, ...(i % 2 && { objective: { near } }) }), terrain);
    for (const { route, players } of groups(after)) if (players) assert.ok(!unseen.has(route[0].airbaseId), `${genre} ${type} ${i}`);
  }
});
