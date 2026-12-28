/**
 * Many trainings of many missions, each judged as any other mission is, by judges that do not know that it is one. `MG_DRAWS=20` makes
 * two hundred of them for each genre; the usual run is shorter.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GENRES } from '../../../src/engine/genres.js';
import { createRandom, pick } from '../../../src/engine/random.js';
import { LEVELS } from '../../../src/engine/templates.js';
import { trainingFrom } from '../../../src/engine/training.js';
import { DATES, judged, orderWith, play, tables } from './mission_kit.js';
import { largeBases as bases, syria as terrain } from './syria.js';

const PER_GENRE = 10 * Number(process.env.MG_DRAWS || 1);
/** Who flies: one flight, two of the same trade, a team of players and of the AI, or nobody yet. */
const HINDS = { type: 'Mi-24P', count: 4 };
const ai = (type, role) => ({ type, count: 2, role, crew: 'ai' });
const CREWS = {
  coldWar: [[HINDS], [{ type: 'F-4E-45MC', count: 2 }], [HINDS, { type: 'Mi-24P', count: 2 }],
    [HINDS, ai('Mirage-F1CE', 'cap'), ai('F-4E-45MC', 'strike')], []],
  modern: [[HINDS], [{ type: 'F-16C_50', count: 4 }], [{ type: 'F-16C_50', count: 2, role: 'cap' }, { type: 'Mi-24P', count: 2 }],
    [HINDS, ai('Mirage-F1CE', 'cap'), ai('F-4E-45MC', 'strike'), ai('F-16C_50', 'sead')], []],
};

function orderOf(genre, i) {
  const random = createRandom('training', `${genre}.${i}`), period = pick(random, Object.keys(DATES));
  const flights = pick(random, CREWS[period]).map((flight) => ({ ...flight }));
  if (flights.length && random() < 0.2) flights[0].airfieldId = pick(random, bases).id;
  return orderWith({
    genre, period, seed: `R${i}`, side: pick(random, ['blue', 'red']), difficulty: pick(random, LEVELS), lang: pick(random, ['fr', 'en']),
    sessionMin: pick(random, [60, 90, 120]), objective: { kind: pick(random, ['any', ...GENRES[genre].kinds]) },
    players: { flights, ...(!flights.length && { expected: 8, kind: 'helicopter' }) },
    extras: { fighters: random() < 0.5, patrols: random() < 0.7, friendly: random() < 0.5 },
  });
}

const objectiveOf = (state) => state.meta.generator.summary.objective;
const levelOf = (state) => LEVELS.indexOf(state.meta.generator.order.difficulty);

for (const genre of Object.keys(GENRES)) test(`${genre}: a training keeps every rule of a mission`, () => {
  const said = {};
  let [made, i] = [0, 0];
  for (; made < PER_GENRE; i++) {
    assert.ok(i < 2 * PER_GENRE, 'most of the missions are drawn');
    const { after } = play(orderOf(genre, i), terrain);
    if (!after.meta.generator) continue;
    made++;
    const around = i % 2 ? 'same' : 'twin', easier = i % 3 === 0, told = `${genre} ${i} ${around}`;
    const training = trainingFrom(after, { terrain, tables, random: createRandom('chance', genre, i), around, easier });
    assert.ok(training.state, `${told}: ${JSON.stringify(training.problem)}`);
    const { draw } = training;
    assert.deepEqual(judged(draw, draw.order, draw.result, terrain), [], told);
    const [a, b] = [after, training.state].map(objectiveOf), away = Math.hypot(a.x - b.x, a.y - b.y);
    assert.ok(around === 'same' ? away < 12000 : away >= 5000 && away <= 40000, `${told}: ${Math.round(away)} m`);
    assert.equal(levelOf(training.state), Math.max(0, levelOf(after) - (easier ? 1 : 0)), told);
    training.refused.forEach(({ code }) => { said[code] = (said[code] ?? 0) + 1; });
  }
  console.log(`# ${genre}: ${made} trainings of ${i} orders; told: ${JSON.stringify(said)}`);
});
