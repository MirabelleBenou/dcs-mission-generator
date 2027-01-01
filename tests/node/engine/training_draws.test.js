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
import { depthOf } from './judge_front.js';
import { DATES, THEATRE, judged, orderWith, play, tables } from './mission_kit.js';
import { largeBases as bases, terrain } from './theatre.js';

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

/** Somebody has to have room for men in a mission of transport, and nobody is taken by a flight that is not there yet. */
const CARRIERS = [[HINDS], [{ type: 'Mi-8MT', count: 2 }], [{ type: 'UH-1H', count: 4 }, { type: 'Mi-24P', count: 2, role: 'support' }],
  [HINDS, ai('Mirage-F1CE', 'cap'), ai('Mi-8MT', 'transport')]];
const crewsFor = (genre, period) => (genre === 'transport' ? CARRIERS : CREWS[period]);

function orderOf(genre, i) {
  const random = createRandom('training', `${genre}.${i}`), period = pick(random, Object.keys(DATES));
  const flights = pick(random, crewsFor(genre, period)).map((flight) => ({ ...flight }));
  if (flights.length && random() < 0.2) flights[0].airfieldId = pick(random, bases).id;
  return orderWith({
    genre, period, seed: `R${i}`, side: pick(random, ['blue', 'red']), difficulty: pick(random, LEVELS), lang: pick(random, ['fr', 'en']),
    sessionMin: pick(random, [60, 90, 120]), objective: { kind: pick(random, ['any', ...GENRES[genre].kinds]) },
    players: { flights, ...(!flights.length && { expected: 8, kind: 'helicopter' }) },
    extras: { fighters: random() < 0.5, patrols: random() < 0.7, friendly: random() < 0.5 },
  });
}

const objectiveOf = (state) => state.meta.generator.summary.objective;
const { front, bullseyes } = tables.theatres.theatres[THEATRE], depth = front && depthOf({ front, bullseyes });
const codesOf = ({ refused }) => refused.map(({ code }) => code);
const ON_THE_LINE = 0.5;
/** How far behind the line, on the side of the enemy: on the line, less than 10 km, 30, 80, or further; the same of our side, below 0. */
function stepOf({ x, y }, { genre, side }) {
  const metres = depth({ x, y }, side === 'blue' ? 'red' : 'blue');
  if (genre === 'support' && metres >= 0 && metres < 2300) return ON_THE_LINE;
  return Math.sign(metres) * (1 + [10000, 30000, 80000].filter((most) => Math.abs(metres) > most).length);
}
/** @returns {boolean} is it as far behind the line as the real one? On the other side of it, it is no training for that one. */
function isAsDeep(real, trained, order) {
  if (!depth) return true;
  const [a, b] = [real, trained].map((state) => stepOf(objectiveOf(state), order));
  assert.ok(a * b > 0, `${order.genre} ${order.seed}: ${a}, then ${b}`);
  return a === b;
}
const levelOf = (state) => LEVELS.indexOf(state.meta.generator.order.difficulty);

for (const genre of Object.keys(GENRES)) test(`${genre}: a training keeps every rule of a mission`, () => {
  const said = {};
  let [made, i, deep] = [0, 0, 0];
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
    deep += isAsDeep(after, training.state, draw.order);
    assert.ok(!codesOf(training).includes('OBJECTIVE_ON_OUR_SIDE'), told);
    assert.equal(levelOf(training.state), Math.max(0, levelOf(after) - (easier ? 1 : 0)), told);
    training.refused.forEach(({ code }) => { said[code] = (said[code] ?? 0) + 1; });
  }
  assert.ok(deep >= 0.9 * made, `${deep} of ${made} are as far behind the line`);
  console.log(`# ${genre}: ${made} trainings of ${i} orders; told: ${JSON.stringify(said)}`);
});

test('where somebody asked for an objective on our side of the line, or troops of ours across it, a training is there too, and no wish',
  { skip: !front && `${THEATRE} has no front line` }, () => {
    const far = (side) => terrain.towns.find((town) => depth(town, side) > 40000 && depth(town, side) < 60000);
    for (const [genre, holder, code] of [['strike', 'blue', 'OBJECTIVE_ON_OUR_SIDE'], ['support', 'red', 'FRIENDS_ACROSS_THE_LINE']]) {
      const { x, y } = far(holder), order = orderWith({ genre, seed: 'asked', objective: { near: { x, y } } });
      const { result, after } = play(order, terrain);
      assert.equal(result.refused.find((r) => r.code === code)?.params.what, undefined);
      for (const around of ['same', 'twin']) {
        const training = trainingFrom(after, { terrain, tables, random: createRandom('chance', genre), around }), { draw } = training;
        assert.deepEqual(judged(draw, draw.order, draw.result, terrain), []);
        assert.ok(isAsDeep(after, training.state, order), `${genre} ${around}`);
        assert.equal(training.refused.find((r) => r.code === code)?.params.what, 'training', `${genre} ${around}`);
      }
    }
  });
