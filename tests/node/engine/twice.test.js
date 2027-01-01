/**
 * A user draws, looks, changes or locks a few groups, and draws again: over Syria, with what he did picked at random. Each draw is
 * followed by the same order, then by another seed. MG_DRAWS sets how many each genre gets: 25 times that number (60 makes 1,500).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runOperation } from '../../../src/core/ops/registry.js';
import { airbaseSides, groups } from '../../../src/core/views.js';
import { draw } from '../../../src/engine/draw.js';
import { driveOf } from '../../../src/engine/drive.js';
import { GENRES } from '../../../src/engine/genres.js';
import { distanceToPath } from '../../../src/engine/geometry.js';
import { createRandom, pick } from '../../../src/engine/random.js';
import { LEVELS } from '../../../src/engine/templates.js';
import { unchanged } from './judge.js';
import { THEATRE, apply, blank, contents, inSlot, orderWith, play, tables, withRole } from './mission_kit.js';
import { largeBases, terrain as syria } from './theatre.js';

const DRAWS = 25 * Number(process.env.MG_DRAWS || 1);
const JETS = { coldWar: 'F-4E-45MC', modern: 'F-16C_50' };
/** All that the map may lack where the user put his flight. */
const MAY_BE_MISSING = ['NO_BRIDGE', 'NO_BUILDING', 'NO_AIRFIELD', 'NO_PLACE', 'NO_ROAD'];

/** An order, on a blank mission or on one where the user already placed his flight. */
function orderOf(genre, random, i) {
  const period = pick(random, ['coldWar', 'modern']);
  const side = pick(random, ['blue', 'red']);
  const flights = Array.from({ length: 1 + Math.floor(random() * 4) }, () => (
    { type: random() < 0.6 ? 'Mi-24P' : JETS[period], count: 1 + Math.floor(random() * 4) }));
  // men are taken by a helicopter; one that somebody placed keeps its load, so he has left them the room
  if (genre === 'transport') flights[0].type = 'Mi-24P';
  const order = orderWith({
    genre, period, side, difficulty: pick(random, LEVELS), seed: `T${i}`, sessionMin: pick(random, [60, 90, 120, 180]),
    objective: { kind: pick(random, ['any', ...GENRES[genre].kinds]) }, players: { flights },
    extras: { fighters: random() < 0.5, patrols: random() < 0.6, friendly: random() < 0.4 },
  });
  if (random() < 0.7) return { order, before: blank() };
  const country = side === 'blue' ? 'CJTF Blue' : 'CJTF Red';
  const flight = { side, country, type: 'Mi-24P', count: 2, player: true, start: 'parkingCold' };
  const placed = apply(blank(), [{ op: 'add_flight', input: { ...flight, airbaseId: pick(random, largeBases).id } }], syria);
  const light = { op: 'set_payload', input: { groupId: groups(placed)[0].id, pylons: {}, fuelShare: 0.6 } };
  const before = genre === 'transport' ? apply(placed, [light], syria) : placed;
  return { order: { ...order, players: { flights: [{ groupId: groups(before)[0].id }] } }, before };
}

/** Locks, renames or gives other orders to one to three groups of the draw, as somebody would: { state, sites } */
function touched(random, state) {
  const sites = new Set();
  let next = state;
  for (let k = 1 + Math.floor(random() * 3); k > 0; k--) {
    const g = pick(random, groups(next).filter((one) => one.meta.source === 'generated'));
    if (!g) break; // a bridge and a flight that was there: the draw placed nothing on the ground
    const others = g.category === 'vehicle' ? [{ locked: false, orders: { alarm: 1 } }] : [];
    const changes = pick(random, [{ locked: true }, { locked: false, name: `Mine ${k}` }, ...others]);
    next = apply(next, [{ op: 'set_group', input: { groupId: g.id, ...changes } }], syria);
    sites.add(g.meta.site);
  }
  return { state: next, sites };
}

const everything = (state) => ({
  groups: contents(state), sides: airbaseSides(state), targets: state.meta.targets.map(({ id, zoneId, ...target }) => target),
  smoke: runOperation({ state, terrain: null, tables }, 'list_triggers', {}).sentences.map(({ values: { colour, menuText } }) => (
    { colour, menuText })),
});

for (const genre of Object.keys(GENRES)) test(`${genre}, drawn twice: same order, same mission; what was touched stays`, () => {
  const seen = { missions: 0, again: 0, keptGroups: 0, notDrawn: 0 };
  for (let i = 0; i < DRAWS; i++) {
    const random = createRandom('twice', genre === 'strike' ? i : `${genre}${i}`);
    const { order, before } = orderOf(genre, random, i);
    const { result, after } = play(order, syria, before);
    if (!result.summary) {
      assert.ok(MAY_BE_MISSING.includes(result.refused[0].code), JSON.stringify([result.refused, order]));
      seen.notDrawn++;
      continue;
    }
    seen.missions++;
    assert.deepEqual(everything(play(order, syria, after).after), everything(after), JSON.stringify(order));

    const { state, sites } = touched(random, after);
    const kept = groups(state).filter((g) => sites.has(g.meta.site));
    for (const next of [order, { ...order, seed: `${order.seed}b` }]) {
      const again = play(next, syria, state);
      if (!again.result.summary) {
        assert.ok(MAY_BE_MISSING.includes(again.result.refused[0].code), JSON.stringify([again.result.refused, next]));
        continue;
      }
      seen.again++;
      const same = new Set([...unchanged(state, again.after)].map((g) => g.id));
      kept.forEach((g) => assert.ok(same.has(g.id), `${g.name} is no longer the same: ${JSON.stringify(next)}`));
      seen.keptGroups += kept.length;
    }
  }
  console.log(`# ${genre} ${JSON.stringify(seen)}`);
});

const CONVOY = { genre: 'interdiction', difficulty: 'hard', objective: { kind: 'convoy' }, extras: { friendly: true },
  players: { flights: [{ type: 'Mi-24P', count: 4 }, { type: 'Mi-24P', count: 4 }] } };
/** As close as this to the road of a column, the judge says that it meets our troops. */
const MEETS_M = 4600;
const lock = ({ id }) => ({ op: 'set_group', input: { groupId: id, locked: true } });

/**
 * Would the next draw be wrong without the rule? It is made with that second column standing where it starts: nothing tells its road.
 * It is what the engine draws once the line that reads the roads of these columns is out of `friends.js`.
 */
function needsTheRule(seed, then) {
  const order = orderWith({ ...CONVOY, seed }), first = play(order, syria).after, [decoy] = inSlot(first, 'decoy');
  if (!decoy) return false;
  const stops = decoy.route.slice(1).map(() => ({ op: 'delete_waypoint', input: { groupId: decoy.id, index: 1 } }));
  const still = apply(first, [...stops, lock(decoy)], syria);
  const { operations } = draw({ ...order, seed: seed + then }, { terrain: syria, state: still, tables });
  const { points } = driveOf(syria, decoy);
  return withRole(apply(still, operations, syria), 'friendly').some((g) => distanceToPath(g, points) < MEETS_M);
}

/** The first six of D0, D1, D2… that have what is asked: they are chosen on any map by the mission that they start from. */
function firstSix(isRight) {
  const found = [];
  for (let i = 0; i < 200 && found.length < 6; i++) if (isRight(`D${i}`)) found.push(`D${i}`);
  assert.equal(found.length, 6);
  return found;
}

const secondColumnOf = (seed) => inSlot(play(orderWith({ ...CONVOY, seed }), syria).after, 'decoy')[0];

/** The first three of 600 that need the rule when the next draw has another seed, `b`: too few to look for them each time. */
const WITH_ANOTHER_SEED = { Syria: ['D10', 'D294', 'D367'], Caucasus: ['D321', 'D453'], PersianGulf: ['D76', 'D77', 'D446'] };

test('our troops stay away from the road of a second column that somebody kept', () => {
  // where a front line parts the sides, that column is beyond it and our troops are not: nobody needs the rule, any of them will do
  const hasFront = Boolean(tables.theatres.theatres[THEATRE].front);
  const six = firstSix((seed) => (hasFront ? Boolean(secondColumnOf(seed)) : needsTheRule(seed, '')));
  console.log(`# ${six}`);
  // the judge measures how far they are from every column
  for (const [seed, then] of [...six.map((one) => [one, '']), ...(WITH_ANOTHER_SEED[THEATRE] ?? []).map((one) => [one, 'b'])]) {
    const order = orderWith({ ...CONVOY, seed }), first = play(order, syria).after, [decoy] = inSlot(first, 'decoy');
    const kept = apply(first, [lock(decoy)], syria);
    const { after } = play({ ...order, seed: seed + then }, syria, kept);
    assert.ok(groups(after).some((g) => g.id === decoy.id));
  }
});
