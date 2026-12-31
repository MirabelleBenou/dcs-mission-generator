/**
 * The generator in a mission where the user has put things already: troops of his where a draw would like to go, vehicles on the road of
 * the column, a column or tanks of his own as the objective. The judge reads each mission. MG_DRAWS sets how many of each: 12 by default.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../../src/core/checks.js';
import { runOperation } from '../../../src/core/ops/registry.js';
import { Refusal } from '../../../src/core/refusal.js';
import { groups } from '../../../src/core/views.js';
import { draw } from '../../../src/engine/draw.js';
import { driveOf } from '../../../src/engine/drive.js';
import { travel } from '../../../src/engine/geometry.js';
import { between, createRandom, pick } from '../../../src/engine/random.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { DATES, THEATRE, blank, orderWith, play, tables } from './mission_kit.js';
import { terrain } from './theatre.js';

const COUNT = 12 * Number(process.env.MG_DRAWS || 1);
/**
 * So many columns of the user for each distance, whatever the map: a second place on a road is found for nine in ten on Syria, but for one
 * in two on the Caucasus and on the Persian Gulf, where the others end in the sea, in the mountains or in the desert.
 */
const ON_A_ROAD = 10 * Number(process.env.MG_DRAWS || 1);
const SIDES = { blue: { country: 'CJTF Blue', tank: 'M-60', carrier: 'M-113', truck: 'M 818', gun: 'Vulcan', enemy: 'red' },
  red: { country: 'CJTF Red', tank: 'T-55', carrier: 'BTR-60', truck: 'Ural-375', gun: 'ZSU-23-4 Shilka', enemy: 'blue' } };

const group = (side, types, { x, y }, route) => ({ op: 'add_group', input: {
  side, country: SIDES[side].country, units: types.map((type) => ({ type })), pos: { x: Math.round(x), y: Math.round(y) },
  ...(route && { route }),
} });

/** An order that no two seeds share, and its first draw on an empty map: where a user would find his troops in the way. */
function orderOf(genre, i) {
  const random = createRandom('populated', `${genre}.${i}`);
  const period = pick(random, Object.keys(DATES));
  const types = ['Mi-24P', 'Mi-24P', 'UH-1H', 'Mi-8MT', { coldWar: 'F-4E-45MC', modern: 'F-16C_50' }[period]];
  const order = orderWith({
    genre, period, date: DATES[period], seed: `P${i}`, side: pick(random, ['blue', 'red']), sessionMin: pick(random, [60, 90, 120]),
    difficulty: pick(random, ['easy', 'normal', 'hard']),
    players: { flights: Array.from({ length: pick(random, [1, 1, 2]) }, () => ({ type: pick(random, types), count: 2 })) },
    extras: { fighters: random() < 0.3, patrols: random() < 0.5, friendly: random() < 0.6 },
  });
  return { order, random, ours: SIDES[order.side], theirs: SIDES[SIDES[order.side].enemy], enemy: SIDES[order.side].enemy };
}

const drawn = (order, state = blank()) => draw(order, { terrain, state, tables });

function freePlace(random, around, [minM, maxM]) {
  for (let i = 0; i < 400; i++) {
    const p = travel(around, random() * 360, between(random, minM, maxM));
    const isOpen = [0, 40, 80, 120, 160].every((metres) => [0, 90, 180, 270].every((deg) => {
      const beside = travel(p, deg, metres);
      return terrain.ground(beside) === 'free' && terrain.slopeDeg(beside) < 12;
    }));
    if (isOpen && !terrain.roads.nearest(p, 20)) return p;
  }
  return null;
}

/** A blank mission with those of these groups that the core takes: some places drawn at random are in a wood or on a slope. */
const missionWith = (operations) => operations.reduce((state, { op, input }) => {
  try {
    return runOperation({ state, terrain, tables }, op, input).state;
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    return state;
  }
}, blank());

test('troops of the user around the places of the draw: nobody meets them before the players, nor drives over them', () => {
  const told = {};
  for (const genre of ['support', 'interdiction', 'airDefence']) for (let i = 0; i < COUNT; i++) {
    const { order, random, ours, theirs, enemy } = orderOf(genre, i);
    const { summary } = drawn(order);
    if (!summary) continue;
    const { objective: goal, meeting, contact, end } = summary;
    const near = (metres) => freePlace(random, goal, metres);
    const there = [
      [order.side, [ours.tank, ours.tank, ours.tank, ours.tank], near([4000, 9000])],
      [enemy, [theirs.gun, theirs.gun], near([3000, 8000])],
      [enemy, [theirs.carrier], near([0, 600])],
      ...(contact ? [[enemy, [theirs.tank], near([800, 4000])]] : []),
      // on the road of the column that the first draw had chosen
      ...(end ? [[pick(random, [order.side, enemy]), [ours.truck], terrain.roads.nearest(pick(random, [meeting, end]), 500)]] : []),
    ].filter(([, , place]) => place && terrain.ground(place) === 'free').map(([side, types, place]) => group(side, types.map((type) => (
      side === order.side ? type : { [ours.truck]: theirs.truck }[type] ?? type)), place));
    const { result } = play(order, terrain, missionWith(there));
    result.refused.forEach(({ code }) => { told[code] = (told[code] || 0) + 1; });
  }
  console.log(`# ${JSON.stringify(told)}`);
});

test('a column of the user: the players meet it on its way, or it is said that it gets there first, and nobody is asked to stop it', () => {
  const seen = { stopped: 0, arrived: 0, refused: 0 };
  const distancesM = [[5000, 15000], [15000, 30000], [30000, 60000]];
  for (const [leastM, mostM] of distancesM) for (let i = 0, found = 0; found < ON_A_ROAD && i < 10 * ON_A_ROAD; i++) {
    const { order, random, theirs, enemy } = orderOf('interdiction', i);
    const { summary } = drawn(order);
    if (!summary) continue;
    const from = terrain.roads.nearest(travel(summary.meeting, random() * 360, random() * 3000), 2500);
    const to = from && terrain.roads.nearest(travel(from, random() * 360, between(random, leastM, mostM)), 2500);
    if (!to || !terrain.roads.path(from, to)) continue;
    const speedKmh = Math.round(between(random, 20, 60));
    const road = [{ pos: { x: to.x, y: to.y }, speedKmh, formation: 'On Road' }];
    const column = group(enemy, [theirs.carrier, theirs.truck, theirs.truck], from, road);
    const before = missionWith([column]);
    if (before === blank()) continue;
    found++;
    const [{ id }] = groups(before);
    const { result, after } = play({ ...order, lang: 'fr', objective: { groupId: id } }, terrain, before);
    if (!result.summary) { seen.refused++; continue; }
    const { success, flights } = after.meta.generator.summary;
    const endS = driveOf(terrain, groups(after).find((g) => g.id === id)).end.atS;
    const isThere = flights.length > 0 && endS < Math.min(...flights.map(({ overS }) => overS));
    seen[isThere ? 'arrived' : 'stopped']++;
    // the road of the column bends: the flight goes to the column, and the checks look for it there
    const isOff = check(after, { terrain, tables }).some(({ code, state }) => code === 'OBJECTIVE_OFF_ROUTE' && state === 'toSee');
    assert.ok(!isOff, JSON.stringify([order, column]));
    if (isThere) assert.equal(success.code, 'DESTROY_OBJECTIVE', JSON.stringify([order, column]));
    const lines = writeBriefing(after, { terrain, side: order.side }).sections.flatMap((s) => s.lines.map((line) => line.text)).join('\n');
    if (success.code === 'DESTROY_OBJECTIVE') assert.ok(!/n’atteint pas|est arrêtée avant/.test(lines), lines);
  }
  console.log(`# ${JSON.stringify(seen)}`);
  assert.ok(seen.stopped > COUNT && seen.arrived > 0, JSON.stringify(seen));
});

test('tanks of the user, with or without our troops in front of them, and a site of his', () => {
  for (let i = 0; i < COUNT; i++) {
    const { order, random, ours, theirs, enemy } = orderOf('support', i);
    const { summary } = drawn(order);
    const place = summary && freePlace(random, summary.objective, [0, 2000]);
    if (!place) continue;
    const facing = random() < 0.4 && freePlace(random, place, [1600, 2600]);
    const tanks = group(enemy, Array(2 + Math.floor(random() * 8)).fill(theirs.tank), place);
    const batch = [tanks, ...(facing ? [group(order.side, Array(3).fill(ours.tank), facing)] : [])];
    const before = missionWith(batch);
    const { id } = groups(before).find((g) => g.side === enemy) ?? {};
    if (!id) continue;
    const { after } = play({ ...order, objective: { groupId: id } }, terrain, before);
    if (after !== before) play({ ...order, seed: `${order.seed}b`, objective: { groupId: id } }, terrain, after);
  }
});
