/** What the generator makes of a map of islands: a strike and a site of missiles from any airfield, and no promise of what has no place there. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { groups } from '../../../src/core/views.js';
import { draw } from '../../../src/engine/draw.js';
import { GENRES, genresOn } from '../../../src/engine/genres.js';
import { createRandom } from '../../../src/engine/random.js';
import { drawPoint } from '../../../src/engine/search.js';
import { THEATRE, blank, orderWith, play, tables } from './mission_kit.js';
import { genresAnywhere, terrain } from './theatre.js';

const WITHOUT = { MarianaIslands: ['support'], MarianaIslandsWWII: ['support', 'interdiction'] };
const isOfIslands = { skip: !terrain.islands && `${THEATRE} is no map of islands` };
const orderOf = (genre, type, more = {}) => orderWith({ genre, seed: `${genre} ${type}`, sessionMin: 120, objective: { kind: 'any' },
  players: { flights: [{ type, count: 2 }] }, ...more });

test('a genre that has no place on a map is refused by its name, and no other map leaves one out', () => {
  const { theatres } = tables.theatres;
  for (const theatre of Object.keys(theatres)) {
    assert.deepEqual(Object.keys(GENRES).filter((genre) => !genresOn(theatre, tables).includes(genre)), WITHOUT[theatre] ?? [], theatre);
  }
  for (const [theatre, missing] of Object.entries(WITHOUT)) for (const genre of missing) {
    const { refused, summary } = draw(orderOf(genre, 'Mi-24P'), { terrain, state: { ...blank(), theatre }, tables });
    assert.deepEqual([refused, summary], [[{ role: 'order', code: 'GENRE_NOT_HERE', params: { genre } }], null]);
  }
});

test('from every airfield of the islands, a helicopter and a plane have something to strike, on land', isOfIslands, () => {
  // Pagan is alone in the north, out of reach of a helicopter
  const fields = terrain.airfields.filter(({ stands, name }) => stands.length >= 4 && !name.startsWith('Pagan'));
  assert.ok(fields.length >= 7);
  for (const genre of genresAnywhere) for (const { id, name } of fields) for (const type of ['Mi-24P', 'A-10A']) {
    const order = orderOf(genre, type, { players: { flights: [{ type, count: 2, airfieldId: id }] } });
    const { after, result } = play(order, terrain);
    assert.ok(result.summary, `${genre} ${type} ${name}: ${JSON.stringify(result.refused)}`);
    const onLand = groups(after).filter(({ category }) => category === 'vehicle').flatMap(({ units }) => units);
    for (const unit of onLand) assert.notEqual(terrain.ground(unit), 'water', `${genre} ${type} ${name}`);
  }
});

test('a place is looked for on the islands, as far as was asked, and not in the sea around them', isOfIslands, () => {
  const [base] = terrain.airfields, random = createRandom('islands', 'points');
  const world = { order: { genre: 'strike', objective: {} }, players: { reach: { minM: 60000, maxM: 160000 } }, terrain };
  let onLand = 0;
  for (let i = 0; i < 400; i++) {
    const p = drawPoint(random, i / 400, world, base), metres = Math.hypot(p.x - base.x, p.y - base.y);
    assert.ok(metres >= 60000 && metres <= 160000);
    if (terrain.ground(p) !== 'water') onLand++;
  }
  assert.ok(onLand > 250, `${onLand} of 400 on land`);
});
