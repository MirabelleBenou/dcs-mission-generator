/** The radar aircraft and the tankers that a draw puts on our side, and the way of a flight by a tanker. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { distance } from '../../../src/core/geo.js';
import { castTankers, clientsOf, levelFor, outOfReach, takesWith } from '../../../src/core/refuelling.js';
import { bestTanker, refuelIndex, tankerOf } from '../../../src/core/refuel-point.js';
import { runOperation } from '../../../src/core/ops/registry.js';
import { circuitOf, supportOf, typesInService, typesNearest } from '../../../src/core/support.js';
import { teamOf } from '../../../src/core/team.js';
import { circleOf, threatOf } from '../../../src/core/threats.js';
import { airbaseSides, groupById, groups } from '../../../src/core/views.js';
import { GENRES } from '../../../src/engine/genres.js';
import { distanceToPath, samplesOf } from '../../../src/engine/geometry.js';
import { lineOf } from '../../../src/engine/line.js';
import { trainingFrom } from '../../../src/engine/training.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { DATES, THEATRE, apply, blank, contents, inSlot, orderWith, play, tables, withRole } from './mission_kit.js';
import { terrain } from './theatre.js';

const DRAWS = 6 * Number(process.env.MG_DRAWS || 1);
const BOTH = { awacs: true, tanker: true };
const HORNETS = { type: 'FA-18C_hornet', count: 2 }, VIPERS = { type: 'F-16C_50', count: 2 }, HOGS = { type: 'A-10C_2', count: 2 };
const line = lineOf(tables.theatres.theatres[THEATRE], terrain);
const codesOf = ({ refused }) => refused.filter(({ role }) => ['awacs', 'tanker'].includes(role))
  .map(({ role, code }) => `${role} ${code}`);
const typesIn = (state, slot) => inSlot(state, slot).map(({ units: [{ type }] }) => type);
const modern = (flights, changes = {}) => orderWith({ period: 'modern', date: DATES.modern, seed: 'posts', players: { flights }, ...changes,
  extras: { ...BOTH, ...changes.extras } });
/** Every place that one of them flies over. */
const flownBy = (state, group) => {
  const { from, to } = circuitOf(state, group), [{ x, y }] = group.route;
  return samplesOf([{ x, y }, from, to], 2000);
};

test('they go round at home from the first second, more than 80 km from everybody and out of reach, on a frequency of their own', () => {
  const count = { awacs: 0, tanker: 0 };
  for (const genre of Object.keys(GENRES)) for (const side of ['blue', 'red']) for (let i = 0; i < DRAWS; i++) {
    const flights = [[{ type: 'Mi-24P', count: 2 }], [HORNETS], [VIPERS, { ...HORNETS, crew: 'ai', role: 'cap' }]][i % 3];
    const all = i % 2 === 0, name = `${genre} ${side} ${i}`;
    const order = modern(flights, { genre, side, seed: name, extras: { fighters: all, patrols: all, friendly: all } });
    const { result, after } = play(order, terrain), all_ = groups(after);
    if (!result.summary) continue;
    const foes = all_.filter((g) => g.side !== side && g.side !== 'neutrals'), sides = airbaseSides(after);
    const nearestM = (p, whose) => Math.min(Infinity, ...terrain.airfields.filter((a) => sides[a.id] === whose).map((a) => distance(a, p)));
    const isHome = line ? (p) => line.depthM(p, side) > 0 : (p) => nearestM(p, side) <= nearestM(p, side === 'blue' ? 'red' : 'blue');
    const ours = withRole(after, 'support');
    ours.forEach((group) => {
      const { kind, circuit, tacan, hasTacan } = supportOf({ state: after, tables }, group), flown = flownBy(after, group);
      count[kind] += 1;
      assert.equal(group.side, side, name);
      assert.deepEqual([group.route[0].type, group.route[0].etaS, group.players], ['turningPoint', 0, 0], name);
      assert.ok(distance(group.route[0], circuit.from) < 6000, name);
      assert.ok(flown.every(isHome), `${name}: across`);
      const enemyM = Math.min(Infinity, ...foes.flatMap((g) => flown.map((p) => Math.min(distance(p, g),
        distanceToPath(p, g.route)))));
      assert.ok(enemyM > 80000, `${name}: ${enemyM}`);
      foes.filter(({ category }) => category !== 'static').map((g) => circleOf(threatOf(g, true, tables)))
        .forEach((c) => assert.ok(flown.every((p) => distance(p, c) > c.reachM), `${name}: under fire`));
      assert.ok(all_.every((g) => g === group || g.frequencyMhz !== group.frequencyMhz), `${name}: ${group.frequencyMhz}`);
      assert.equal(Boolean(tacan), hasTacan, name);
      assert.deepEqual(group.meta.why.map(({ code }) => code), ['FAR_FROM_ENEMY', 'OUT_OF_THEIR_REACH', 'ALONG_THE_FRONT']);
    });
    const channels = ours.map((g) => supportOf({ state: after, tables }, g).tacan?.channel).filter(Boolean);
    assert.equal(new Set(channels).size, channels.length, name);
    // everyone that was asked for is there, or its box is answered
    const isAnswered = (slot) => inSlot(after, slot).length || codesOf(result).some((said) => said.startsWith(slot));
    assert.ok(isAnswered('awacs') && isAnswered('tanker'), name);
  }
  assert.ok(count.awacs > DRAWS * 6 && count.tanker > DRAWS * 6, JSON.stringify(count));
});

test('the tanker is the one of those who fly: boom, basket, or two when nobody does both; at a speed that they hold', () => {
  const tankersOf = (flights, changes) => {
    const { result, after } = play(modern(flights, changes), terrain);
    return { said: codesOf(result), after, types: ['tanker', 'tanker2'].flatMap((slot) => typesIn(after, slot)) };
  };
  assert.deepEqual(tankersOf([VIPERS]).types, ['KC-135']);
  assert.deepEqual(tankersOf([HORNETS]).types, ['KC135MPRS']);
  const { types, after } = tankersOf([VIPERS, { ...HORNETS, crew: 'ai', role: 'cap' }]);
  assert.deepEqual(types, ['KC-135', 'KC135MPRS']);
  const [a, b] = withRole(after, 'support').filter((g) => g.meta.slot.startsWith('tanker'));
  assert.ok(flownBy(after, a).every((p) => flownBy(after, b).every((q) => distance(p, q) > 15000)), 'each has its own sky');
  assert.notEqual(a.units[0].callsign, b.units[0].callsign);
  const slow = tankersOf([HOGS]), [tanker] = inSlot(slow.after, 'tanker');
  assert.ok(outOfReach(tables, 'A-10C_2', { altM: 6700, speedKmh: supportOf({ state: after, tables }, a).circuit.speedKmh }));
  assert.ok(clientsOf({ state: slow.after, tables }, tanker).every(({ reach }) => reach === null));
  assert.deepEqual(levelFor(tables, 'KC-135', ['F-16C_50']), {}, 'as the tool of the map puts it');
  const red = tankersOf([VIPERS], { side: 'red' });
  assert.deepEqual([red.types, red.said], [[], ['tanker NO_TANKER_FOR']]);
  const rotors = tankersOf([{ type: 'Mi-24P', count: 2 }]);
  assert.deepEqual([rotors.types, rotors.said], [['KC-135'], ['tanker NOBODY_REFUELS']]);
});

test('a year that has none gets the nearest ones, a side that has none gets none, and both are said', () => {
  const at = (year, side) => play(orderWith({ side, seed: 'years', date: `${year}-06-15`, extras: BOTH }), terrain);
  const early = at(1970, 'red');
  assert.deepEqual([typesIn(early.after, 'awacs'), typesIn(early.after, 'tanker')], [['A-50'], ['IL-78M']]);
  const told = codesOf(early.result).filter((said) => !said.endsWith('NOBODY_REFUELS'));
  assert.deepEqual(told, ['awacs OF_OTHER_YEARS', 'tanker OF_OTHER_YEARS']);
  const { years, ...nearest } = typesNearest({ state: blank(), tables }, { side: 'red', kind: 'awacs', year: 1970 });
  assert.ok(years[0] > 1970 && nearest.lacks === null);
  // what the year has is what it was
  for (const kind of ['awacs', 'tanker']) for (const [side, year] of [['blue', 1985], ['red', 2008], ['blue', 1962]]) {
    const wanted = { side, kind, year }, ctx = { state: blank(), tables }, inYear = typesInService(ctx, wanted);
    if (!inYear.lacks) assert.deepEqual(typesNearest(ctx, wanted), { ...inYear, years: null });
  }
  assert.deepEqual(typesIn(at(1970, 'blue').after, 'tanker'), ['KC-135']);
  assert.deepEqual(typesIn(at(1975, 'blue').after, 'awacs'), ['E-2C']);
  assert.equal(typesInService({ state: blank(), tables }, { side: 'nobody', kind: 'awacs', year: 1985 }).lacks, 'NOBODY_HAS_ONE');
  assert.deepEqual(castTankers(tables, [], ['F-16C_50']), { casts: [], without: ['F-16C_50'] });
  assert.equal(takesWith(tables, 'F-16C_50'), 'boom');
});

test('the rest of the draw is what it is without them, and they go with it, unless somebody holds them', () => {
  const order = modern([VIPERS]), { after, result } = play(order, terrain);
  const without = play({ ...order, extras: { fighters: false, patrols: false, friendly: false } }, terrain);
  assert.deepEqual(contents(after).filter(({ meta }) => meta?.role !== 'support'), contents(without.after));
  const next = play({ ...order, seed: 'next' }, terrain, after);
  assert.equal(withRole(next.after, 'support').length, 2);
  assert.notDeepEqual(withRole(next.after, 'support').map(({ x }) => x), withRole(after, 'support').map(({ x }) => x));
  assert.deepEqual(withRole(play({ ...order, seed: 'next', extras: {} }, terrain, after).after, 'support'), []);
  const [radar] = inSlot(after, 'awacs');
  const locked = apply(after, [{ op: 'lock_groups', input: { groupIds: [radar.id], locked: true } }], terrain);
  const held = play({ ...order, seed: 'next' }, terrain, locked).after;
  assert.deepEqual(inSlot(held, 'awacs').map(({ x, y }) => ({ x, y })), [{ x: radar.x, y: radar.y }], 'it stays, and no other comes');
  const other = play(order, terrain, after, { awacs: 1 });
  assert.notEqual(inSlot(other.after, 'awacs')[0].x, radar.x);
  const others = (state) => contents(state).filter(({ meta }) => meta?.slot !== 'awacs');
  assert.deepEqual(others(other.after), others(after));
  assert.ok(result.summary.slots.awacs > 0);
});

test('the briefing of their side tells them, that of the other side does not', () => {
  const { after } = play(modern([VIPERS]), terrain), plain = (told) => JSON.stringify(told);
  assert.match(plain(writeBriefing(after, { lang: 'fr', side: 'blue' })), /E-3A.*KC-135|KC-135.*E-3A/);
  assert.doesNotMatch(plain(writeBriefing(after, { lang: 'fr', side: 'red' })), /E-3A|KC-135/);
});

test('a training has its own, elsewhere', () => {
  const { after } = play(modern([VIPERS]), terrain);
  let n = 0;
  const made = trainingFrom(after, { terrain, tables, random: () => ((n += 1) * 0.6180339887) % 1, around: 'twin' });
  assert.ok(!made.problem, JSON.stringify(made.problem));
  const [theirs, its] = [after, made.state].map((state) => withRole(state, 'support'));
  assert.equal(its.length, theirs.length);
  assert.ok(its.every((g) => theirs.every((other) => distance(g, other) > 1000)));
});

test('a flight goes by the tanker when somebody asks for it: its hour over the objective holds, and it leaves sooner', () => {
  const flights = [VIPERS, { type: 'F-4E-45MC', count: 2, crew: 'ai', role: 'sead' }];
  const { after, result } = play(modern(flights, { genre: 'airDefence', sessionMin: 180 }), terrain);
  const flight = inSlot(after, 'flight1')[0], { tanker, detourM } = bestTanker({ state: after, tables }, flight);
  assert.equal(refuelIndex(after, flight), -1, 'nobody is sent there by itself');
  const run = (state, tankerId) => runOperation({ state, terrain, tables }, 'set_refuelling', { groupId: flight.id, tankerId });
  const { state: sent, index } = run(after, tanker.id), now = groupById(sent, flight.id);
  assert.deepEqual([now.route[index].name, now.route[index + 1].name, now.route.length], ['AAR', 'AAR-2', flight.route.length + 2]);
  assert.ok(index < now.route.findIndex(({ name }) => name === 'IP'), 'before it does its part');
  assert.equal(tankerOf(sent, now).id, tanker.id);
  assert.ok(detourM > 0);
  const memberOf = (state) => teamOf(state, groups(state)).members.find(({ group }) => group.id === flight.id);
  const [was, is] = [after, sent].map(memberOf);
  assert.ok(is.takeOffS < was.takeOffS || is.gapS > 0, `${was.takeOffS} ${is.takeOffS} ${is.gapS}`);
  assert.ok(Math.abs(is.onStationS - was.onStationS - (is.gapS ?? 0)) <= 60, `${was.onStationS} ${is.onStationS} ${is.gapS}`);
  // the next draw leaves it on its way, with its tanker
  const next = play(modern(flights, { genre: 'airDefence', sessionMin: 180, seed: 'next',
    players: { flights: [{ groupId: flight.id }, flights[1]] } }), terrain, sent).after;
  assert.equal(tankerOf(next, groupById(next, flight.id)).id, tanker.id);
  const { state: back } = run(sent, null), route = (state) => groupById(state, flight.id).route.map(({ x, y }) => [x, y]);
  assert.deepEqual(route(back), route(after));
  assert.equal(memberOf(back).onStationS, was.onStationS);
  assert.ok(result.summary.package.flights.length === 2);
});
