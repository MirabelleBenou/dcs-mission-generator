/**
 * The whole of Syria: the four genres and all that each may be about, two sides, two periods, three difficulties, with and without flights;
 * from anywhere, from a base drawn at random, near a place drawn at random. MG_DRAWS sets how many draws each case gets: a strike has 312
 * (10 makes 3,120), close support and air defence 48, an interdiction 72 (21 makes a thousand or more of each).
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { check } from '../../../src/core/checks.js';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { groups } from '../../../src/core/views.js';
import { draw } from '../../../src/engine/draw.js';
import { GENRES } from '../../../src/engine/genres.js';
import { createRandom, pick } from '../../../src/engine/random.js';
import { LEVELS } from '../../../src/engine/templates.js';
import { unchanged } from './judge.js';
import { DATES, THEATRE, blank, contents, orderWith, play, tables } from './mission_kit.js';
import { largeBases as bases, terrain } from './theatre.js';

const PER_CASE = Number(process.env.MG_DRAWS || 1);
const PRIVATE = process.env.MG_PRIVATE_MISSIONS;
/** A draw answers a finger on a tablet: past this, one waits. */
const FELT_MS = 250;
/**
 * What a draw of each genre costs, in units of a fixed piece of work that is timed beside it: the machine may be fast or slow, busy or not.
 * Twice that is too much, so that a draw that takes three times longer is seen. Each map has its own values, for its roads, its airfields
 * and its woods are not as many: those of Syria are the first that were taken; those of Germany and of the Caucasus are the middle one of
 * three passes of this test on the machine where 0.7.0 was written, on 31 December 2026: 0.72 to 0.75, 2.94 to 3.05, 1.12 to 1.20 and
 * 1.05 to 1.09 for the one, 0.54 to 0.56, 1.19 to 1.32, 0.83 to 0.87 and 0.51 to 0.55 for the other. Those of the Persian Gulf are taken
 * in the same way: 0.48 to 0.55, 1.61 to 1.66, 0.73 to 0.78 and 0.45 to 0.49; and those of Nevada and of Normandy, on 1 January 2027:
 * 0.42 to 0.43, 1.00 to 1.08, 0.60 to 0.62 and 0.35 to 0.41; 0.39, 2.96 to 3.00, 0.84 to 0.93 and 0.40 to 0.43. With the front line of
 * Germany, a close support looks for two forces at home on each side of it that see each other: there are few such places. A transport was
 * timed once on each map, on 1 January 2027: 0.80 to 1.50, and 3.03 in Germany, where the men may be asked for far across the line.
 */
const USUAL_COST = {
  Syria: { strike: 0.6, support: 1.3, interdiction: 0.65, airDefence: 0.6, transport: 1 },
  GermanyCW: { strike: 0.74, support: 3, interdiction: 1.13, airDefence: 1.08, transport: 3 },
  Caucasus: { strike: 0.55, support: 1.23, interdiction: 0.85, airDefence: 0.52, transport: 1 },
  PersianGulf: { strike: 0.54, support: 1.65, interdiction: 0.75, airDefence: 0.48, transport: 0.9 },
  Normandy: { strike: 0.39, support: 3, interdiction: 0.89, airDefence: 0.42, transport: 1 },
  Nevada: { strike: 0.43, support: 1.04, interdiction: 0.61, airDefence: 0.38, transport: 0.8 },
}[THEATRE];
const TOO_MUCH = 2;
const HAS_LINE = Boolean(tables.theatres.theatres[THEATRE].front);
/** One order in so many may find no place; and more where it wants a fight hundreds of kilometres behind that line, or
 * among the woods and the slopes of the Caucasus. */
const PLACELESS_IN = { Caucasus: 20 }[THEATRE] ?? (HAS_LINE ? 40 : 100);
const REFERENCE_EVERY = 12;
/** How many times each dozen is drawn. */
const TURNS = 3;

/** What may be missing where the user insists on a place or on a base: the map has no such thing there. */
const MAY_BE_MISSING = {
  bridge: 'NO_BRIDGE', building: 'NO_BUILDING', runway: 'NO_AIRFIELD', interdiction: 'NO_ROAD',
};
/** What a check finds in a draw, the draw has said itself. */
const SAID_BY_THE_DRAW = { TOO_FAR: 'TOO_FAR_FOR_SESSION', ROUTE_UNDER_FIRE: 'WAY_UNDER_FIRE', BASE_UNDER_FIRE: 'BASE_UNDER_THREAT' };
const YEARS = { coldWar: [1961, 1991], modern: [1992, 2012] };
/** Before that year, some of the equipment of the lists did not exist. */
const ALL_IN_SERVICE_FROM = 1971;

/** Men are taken by a flight that is there, whose cabin is known; there is only one kind of place for them, so it is drawn more often. */
const isLift = (genre) => genre === 'transport';
const LIFTS = 4;

function* cases(genre) {
  const [flown, times] = isLift(genre) ? [[true], LIFTS] : [[true, false], 1];
  for (const kind of GENRES[genre].kinds) for (const side of ['blue', 'red']) for (const period of Object.keys(DATES)) {
    for (const difficulty of LEVELS) for (const flying of flown) {
      for (let i = 0; i < times * PER_CASE; i++) yield { genre, kind, side, period, difficulty, flying, i };
    }
  }
}

function orderOf({ genre, kind, side, period, difficulty, flying, i }) {
  const seed = [...(genre === 'strike' ? [] : [genre]), kind, side, period, difficulty, flying, i].join('.');
  const random = createRandom('case', seed);
  const where = pick(random, ['anywhere', 'base', 'near']);
  const other = isLift(genre) ? 'UH-1H' : { coldWar: 'F-4E-45MC', modern: 'F-16C_50' }[period];
  const type = random() < 0.5 ? 'Mi-24P' : other;
  const flight = { type, count: 1 + Math.floor(random() * 4), ...(where === 'base' && { airfieldId: pick(random, bases).id }) };
  const expected = { expected: 2 + Math.floor(random() * 14), kind: pick(random, ['plane', 'helicopter']) };
  const year = YEARS[period][0] + Math.floor(random() * (YEARS[period][1] - YEARS[period][0] + 1));
  const order = orderWith({
    genre, side, period, difficulty, seed, date: `${year}-06-15`, sessionMin: pick(random, [60, 90, 120, 180]), objective: { kind },
    players: flying ? { flights: [flight] } : { flights: [], ...expected },
    extras: { fighters: random() < 0.5, patrols: random() < 0.7, friendly: random() < 0.5 },
  });
  if (where === 'near') order.objective.near = roadside(random);
  return { order, where };
}

function roadside(random) {
  const { minX, maxX, minY, maxY } = terrain.bounds;
  for (;;) {
    const p = { x: minX + random() * (maxX - minX), y: minY + random() * (maxY - minY) };
    if (terrain.ground(p) === 'free' && terrain.roads.nearest(p, 1500)) return p;
  }
}

for (const genre of Object.keys(GENRES)) test(`${genre}: every draw over Syria keeps the rules, or the map has nothing to offer`, () => {
  const failures = {};
  let drawn = 0;
  for (const one of cases(genre)) {
    const missing = MAY_BE_MISSING[genre] || MAY_BE_MISSING[one.kind];
    const { order, where } = orderOf(one);
    const { result, after } = play(order, terrain);
    if (!result.summary) {
      const { code } = result.refused[0];
      failures[code] = (failures[code] || 0) + 1;
      if (code === 'NOT_IN_SERVICE' && Number(order.date.slice(0, 4)) < ALL_IN_SERVICE_FROM) continue;
      if (where === 'anywhere') assert.equal(code, 'BUDGET_SPENT', JSON.stringify(order));
      else assert.ok(['BUDGET_SPENT', 'NO_PLACE', missing].includes(code), JSON.stringify([code, order]));
      continue;
    }
    drawn++;
    const said = result.refused.map(({ code }) => code);
    // whoever orders an aircraft before its time is told so, and gets it
    const isOrdered = ({ type }) => order.players.flights.some((flight) => flight.type === type);
    // and so is whoever chose a short runway: the draw never takes another one
    const isHisBase = ({ base }) => order.players.flights.some(({ airfieldId }) => (
      terrain.airfields.find(({ id }) => id === airfieldId)?.name === base));
    const isHisWish = ({ code, params }) => (code === 'TOO_RECENT' && params.found.every(isOrdered))
      || (code === 'RUNWAY_SHORT' && params.found.every(isHisBase));
    const found = check(after, { terrain, tables }).filter((c) => c.state === 'toSee' && !isHisWish(c)).map((c) => c.code);
    assert.deepEqual(found.filter((code) => !said.includes(SAID_BY_THE_DRAW[code])), [], JSON.stringify(order));
  }
  assert.ok((failures.NO_PLACE || 0) <= drawn / PLACELESS_IN, `${failures.NO_PLACE} orders without a place, for ${drawn} missions`);
  console.log(`# ${genre}: ${drawn} missions; not drawn: ${JSON.stringify(failures)}`);
});

/** Numbers, objects, lists and texts, as a draw has them, and nothing of ours: it only changes with the machine. */
function reference() {
  let [seed, total] = [1, 0];
  const next = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  for (let round = 0; round < 6; round++) {
    const points = Array.from({ length: 1500 }, (_, id) => ({ id, x: next() * 1e5, y: next() * 1e5 })).sort((a, b) => a.x - b.x);
    for (const p of points.slice(0, 60)) total += points.filter((q) => Math.hypot(p.x - q.x, p.y - q.y) < 1e4).length;
    total += JSON.stringify(points.map((p) => ({ ...p, name: `P-${p.id}` }))).length;
  }
  return total;
}

for (const genre of Object.keys(GENRES)) test(`${genre}: a draw takes no longer than it did, and nobody waits for one`, () => {
  const orders = [...cases(genre)].map((one) => orderOf(one).order);
  const state = blank();
  const msOf = (work) => {
    const from = process.cpuUsage();
    work();
    return process.cpuUsage(from).user / 1000;
  };
  for (let i = 0; i < 5; i++) reference();
  draw(orders[0], { terrain, state, tables });
  // whatever else the machine does only ever adds time: of several turns, the best one says what the work costs. The reference and
  // the draws take turns, so that both have the same quiet moments and the same busy ones
  const best = Array.from({ length: Math.ceil(orders.length / REFERENCE_EVERY) }, (_, i) => {
    const some = orders.slice(i * REFERENCE_EVERY, (i + 1) * REFERENCE_EVERY);
    const turns = Array.from({ length: TURNS }, () => (
      { unit: msOf(reference), all: msOf(() => some.forEach((order) => draw(order, { terrain, state, tables }))) }));
    return { count: some.length, unit: Math.min(...turns.map((turn) => turn.unit)), all: Math.min(...turns.map((turn) => turn.all)) };
  });
  const sumOf = (field) => best.reduce((sum, one) => sum + one[field], 0);
  const mean = sumOf('all') / orders.length, unit = sumOf('unit') / best.length, cost = mean / unit;
  const worst = Math.max(...best.map(({ all, count }) => all / count));
  const said = `${mean.toFixed(1)} ms on average, ${worst.toFixed(0)} in the slowest dozen; ${cost.toFixed(2)} times the reference`;
  console.log(`# ${genre}: ${said} (${unit.toFixed(1)} ms)`);
  assert.ok(mean < FELT_MS, said);
  assert.ok(cost < TOO_MUCH * USUAL_COST[genre], `${said}, for ${USUAL_COST[genre]} usually`);
});

test('planes that open the way beside ten helicopters are found theirs without anybody waiting for it', () => {
  const flights = [{ type: 'Mi-8MT', count: 4 }, { type: 'Ka-50', count: 4 }, { type: 'Su-25T', count: 2, crew: 'ai', role: 'support' }];
  const costs = [0, 2, 3].map((n) => {
    const order = orderWith({ genre: 'transport', seed: `d${n}`, side: 'red', period: 'modern', date: '2008-05-12', sessionMin: 90,
      difficulty: n % 2 ? 'hard' : 'normal', players: { flights } });
    const costOf = (work) => { const from = process.cpuUsage(); work(); return process.cpuUsage(from).user; };
    return costOf(() => draw(order, { terrain, state: blank(), tables })) / Math.min(...[0, 1, 2].map(() => costOf(reference)));
  });
  // it took 180 to 240 times the reference on Syria, and takes 25 to 45
  assert.ok(Math.max(...costs) < 110, costs.map(Math.round).join());
});

test('a mission drawn in Syria goes through the .miz and back', async () => {
  for (const kind of ['samSite', 'bridge', 'runway']) {
    const { after } = play(orderWith({ objective: { kind }, extras: { patrols: true, friendly: true, fighters: true } }), terrain);
    const read = await openMiz(await saveMiz(after));
    assert.deepEqual(contents(read), contents(after));
    assert.deepEqual(read.meta, after.meta);
  }
});

test('around real missions, nothing that they hold moves', { skip: !PRIVATE && 'MG_PRIVATE_MISSIONS is not set' }, async () => {
  for (const file of readdirSync(PRIVATE).filter((name) => name.endsWith('.miz'))) {
    const before = await openMiz(new Uint8Array(readFileSync(join(PRIVATE, file))));
    if (before.theatre !== 'Syria') continue;
    for (let i = 0; i < 24; i++) {
      const genre = ['strike', 'support', 'interdiction', 'airDefence'][i % 4];
      const order = orderWith({ genre, side: i % 8 < 4 ? 'red' : 'blue', difficulty: LEVELS[i % 3], seed: `P${i}` });
      const { after } = play(order, terrain, before);
      assert.equal(unchanged(before, after).size, groups(before).length, 'a group of the file changed');
    }
  }
});
