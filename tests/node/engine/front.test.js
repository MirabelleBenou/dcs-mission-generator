/**
 * The line that parts the two sides. On a map that has one, the draws are judged by `judge_front.js`; on one that has none, they are what
 * they were before there was any line: the prints of tests/fixtures/engine/draws_without_a_line.json were taken then. A change of the
 * generator that is meant to change the draws takes them again: MG_TAKE_PRINTS=1 node --test tests/node/engine/front.test.js
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { draw } from '../../../src/engine/draw.js';
import { GENRES } from '../../../src/engine/genres.js';
import { createRandom, pick } from '../../../src/engine/random.js';
import { LEVELS } from '../../../src/engine/templates.js';
import { DATES, THEATRE, apply, blank, orderWith, tables } from './mission_kit.js';
import { largeBases, terrain } from './theatre.js';

const PRINTS = 'tests/fixtures/engine/draws_without_a_line.json';
const DRAWS_OF_A_GENRE = 36;

/** From anywhere, from a base, near a place, by a team, with all the extras or none. */
function orderNumber(genre, i) {
  const random = createRandom('print', `${genre}.${i}`);
  const period = pick(random, Object.keys(DATES)), town = pick(random, terrain.towns);
  const base = i % 3 === 1 && { airfieldId: pick(random, largeBases).id };
  const plane = { type: period === 'modern' ? 'F-16C_50' : 'F-4E-45MC', count: 2 };
  const flights = [random() < 0.5 ? { type: 'Mi-24P', count: 1 + i % 4, ...base } : { ...plane, ...base },
    ...(i % 6 === 0 ? [{ ...plane, crew: 'ai', role: 'cap' }] : [])];
  const all = random() < 0.6;
  return orderWith({ genre, period, date: DATES[period], seed: `print${i}`, side: i % 2 ? 'red' : 'blue', difficulty: LEVELS[i % 3],
    sessionMin: pick(random, [60, 90, 120, 180]), players: { flights, ...(i % 9 === 2 && { farp: true }) },
    objective: { ...(i % 3 === 2 && { near: { x: Math.round(town.x) + 3000, y: Math.round(town.y) } }) },
    extras: { fighters: all, patrols: all, friendly: all } });
}

/** One draw in six is made again over the mission of the first. */
function printOf(genre, i) {
  const order = orderNumber(genre, i), first = draw(order, { terrain, state: blank(), tables });
  const again = i % 6 === 5 && first.summary
    && draw({ ...order, seed: 'again' }, { terrain, state: apply(blank(), first.operations, terrain), tables });
  return createHash('sha256').update(JSON.stringify([first, again])).digest('hex').slice(0, 12);
}

test('on a map without a front line, every draw is the one that it was before there were any',
  { skip: Boolean(tables.theatres.theatres[THEATRE].front) && `${THEATRE} has a front line` }, () => {
    const prints = Object.fromEntries(Object.keys(GENRES).map((genre) => [
      genre, Array.from({ length: DRAWS_OF_A_GENRE }, (_, i) => printOf(genre, i))]));
    if (process.env.MG_TAKE_PRINTS) writeFileSync(PRINTS, `${JSON.stringify({ [THEATRE]: prints }, null, 1)}\n`);
    assert.deepEqual(prints, JSON.parse(readFileSync(PRINTS, 'utf8'))[THEATRE]);
  });
