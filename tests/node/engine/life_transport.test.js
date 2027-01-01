/** A transport on bases that have life: the draw is the same, nobody and no landing is under a thing, no flight misses a stand. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../../src/core/checks.js';
import { LANDS } from '../../../src/core/route.js';
import { sentencesOf } from '../../../src/core/triggers/ours.js';
import { groups } from '../../../src/core/views.js';
import { draw } from '../../../src/engine/draw.js';
import { judgeLife, lifeOfMission } from './judge_life.js';
import { judgeTransport } from './judge_transport.js';
import { THEATRE, apply, blank, orderWith, tables } from './mission_kit.js';
import { terrain } from './theatre.js';

const MANY = Number(process.env.MG_LIFE_TRANSPORT || 12);
/** From a thing to a man who waits, and to where an aircraft lands: as from an aircraft that leaves. */
const [FROM_MEN_M, FROM_LANDING_M] = [25, 50];

const byAi = { type: 'UH-1H', count: 2, crew: 'ai', role: 'transport' };
const codesOf = (state) => check(state, { terrain, tables }).filter(({ status }) => status === 'wrong').map(({ code }) => code);
const without = ({ operations }) => operations.filter(({ op }) => op !== 'set_generator');
const near = (pieces, points, metres) => points.filter((p) => pieces.some(({ units: [u] }) => Math.hypot(u.x - p.x, u.y - p.y) < metres));

/** The men who are taken, and where the flights land away from their base: the marks of sentences and the points that tell something. */
function ofTransport(state) {
  const all = groups(state), men = all.filter((g) => g.meta?.slot === 'pickup').flatMap((g) => g.units);
  const marks = sentencesOf(state, tables).flatMap(({ values }) => (values.to ? [values.to] : []));
  const isOutside = (p) => p.airbaseId === null && p.padUnitId === null && (p.tasks > 0 || LANDS.includes(p.type));
  const points = all.filter((g) => g.category === 'helicopter').flatMap(({ route }) => route.slice(1).filter(isOutside));
  return { men, places: [...marks, ...points] };
}

test(`${MANY} missions of transport of ${THEATRE} are given life, and nobody and no landing is under a thing of it`, () => {
  let missions = 0, pieces = 0;
  for (let i = 0; i < MANY * 3 && missions < MANY; i++) {
    const order = orderWith({ genre: 'transport', seed: `LT${i}`, side: i % 2 ? 'red' : 'blue', sessionMin: 150,
      players: { farp: i % 3 === 0, flights: [{ type: i % 2 ? 'Mi-8MT' : 'UH-1H', count: 2 + (i % 3) }, ...(i % 4 < 2 ? [byAi] : [])] } });
    const life = { level: 'rich', where: i % 2 ? 'side' : 'players' };
    const drawn = draw(order, { terrain, state: blank(), tables });
    if (!drawn.operations.length) continue;
    const lively = draw({ ...order, life }, { terrain, state: blank(), tables }), said = JSON.stringify(order);
    missions++;
    assert.deepEqual(without(lively).slice(0, without(drawn).length), without(drawn), `${said}: the draw is another one`);
    assert.deepEqual([lively.name, lively.refused, lively.summary], [drawn.name, drawn.refused, drawn.summary], said);
    const plain = apply(blank(), drawn.operations, terrain), lived = apply(blank(), lively.operations, terrain);
    assert.deepEqual(judgeTransport({ before: blank(), after: lived }, order, lively, { terrain, tables }), [], said);
    assert.deepEqual(judgeLife({ plain, lived, terrain, asked: lively.life.asked, tables }), [], said);
    assert.deepEqual(codesOf(lived), codesOf(plain), said);
    const { men, places } = ofTransport(lived), put = lifeOfMission(lived);
    assert.ok(men.length > 0 && places.length > 0, `${said}: nothing to look at`);
    assert.deepEqual(near(put, men, FROM_MEN_M), [], `${said}: a man is under it`);
    assert.deepEqual(near(put, places, FROM_LANDING_M), [], `${said}: a landing is under it`);
    pieces += put.length;
  }
  assert.ok(missions >= MANY * 0.9 && pieces > missions, `${missions} missions, ${pieces} pieces`);
});
