/** The genre « Transport »: who takes whom, what stays when somebody holds it, and a mission that DCS would play to its end. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { carriages } from '../../../src/core/carriage.js';
import { distance } from '../../../src/core/geo.js';
import { problemsOf } from '../../../src/core/triggers/check.js';
import { sentencesOf } from '../../../src/core/triggers/ours.js';
import { refsOfValues } from '../../../src/core/triggers/recipes.js';
import { groups, tasksAt } from '../../../src/core/views.js';
import { draw } from '../../../src/engine/draw.js';
import { reasonsNow } from '../../../src/ui/why.js';
import { flatland } from './flatland.js';
import { apply, blank, contents, firstMission, inSlot, named, orderWith, play, tables } from './mission_kit.js';
import { terrain } from './theatre.js';

const HIPS = { type: 'Mi-8MT', count: 2 }, HUEYS = { type: 'UH-1H', count: 2 }, HOKUMS = { type: 'Ka-50', count: 2 };
const byAi = (flight, role) => ({ ...flight, crew: 'ai', role });
const liftOf = (flights, { players, ...changes } = {}) => orderWith({ genre: 'transport', players: { flights, ...players }, ...changes });
const seeds = (count) => Array.from({ length: count }, (_, i) => `L${i}`);
const metres = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const noted = ({ after }) => after.meta.generator.summary;
const ofPlayers = (state) => sentencesOf(state, tables).filter(({ recipe }) => recipe === 'troopsCarried');
const refusals = ({ result }) => result.refused.map(({ code }) => code);

test('one group for each aircraft, one sentence for the flight, and its marks are the points of its route', () => {
  seeds(6).forEach((seed) => {
    const { after } = play(liftOf([{ ...HUEYS, count: 3 }], { seed, side: 'blue', lang: seed === 'L1' ? 'en' : 'fr' }), flatland);
    const [sentence, ...others] = ofPlayers(after), flight = named(after, 'FLT-01');
    assert.equal(others.length, 0);
    assert.equal(sentence.values.troops.length, 3);
    assert.equal(sentence.values.enough ?? 3, 3, 'three quarters of three, rounded up');
    const names = flight.route.map(({ name }) => name);
    assert.ok(names.includes(sentence.values.fromMark.toUpperCase()) && names.includes(sentence.values.toMark.toUpperCase()), names.join());
    assert.equal(sentence.values.beforeS, noted({ after }).byS);
    assert.ok(sentence.values.late.length > 10, 'the hour that passes is told');
  });
});

test('the cabin of DCS has the last word: four men in a Seahawk, three in a Ka-27, a squad in all that has more room', () => {
  const cabins = [['SH-60B', 'blue', 4], ['Ka-27', 'red', 3], ['UH-60A', 'blue', 8], ['CH-47Fbl1', 'blue', 8], ['Mi-26', 'red', 8]];
  for (const [type, side, men] of cabins) {
    // the draw only brings in what somebody can fly: the others are flights that are there already
    const flight = { side, country: side === 'red' ? 'CJTF Red' : 'CJTF Blue', type, count: 2, player: false, start: 'parkingCold' };
    const before = apply(blank(), [{ op: 'add_flight', input: { ...flight, airbaseId: flatland.airfields[0].id } }], flatland);
    const flights = [{ groupId: groups(before)[0].id, role: 'transport', crew: 'ai' }, { type: 'Ka-50', count: 2 }];
    const { operations } = draw(liftOf(flights, { side, sessionMin: 120 }), { terrain: flatland, state: before, tables });
    const after = apply(before, operations, flatland);
    assert.deepEqual(inSlot(after, 'pickup').map(({ units }) => units.length), [men, men], type);
  }
  const { refused } = draw(liftOf([{ type: 'Ka-50', count: 2 }]), { terrain: flatland, state: blank(), tables });
  assert.equal(refused[0].code, 'NOBODY_CARRIES', 'no cabin at all');
});

test('the men never weigh more than the aircraft takes: a Hind leaves some of its fuel, a lone aircraft goes twice', () => {
  const { after } = play(liftOf([{ type: 'Mi-24P', count: 2 }], { side: 'red' }), flatland);
  assert.deepEqual(inSlot(after, 'pickup').map(({ units }) => units.length), [8, 8]);
  const alone = firstMission((i) => liftOf([{ ...HUEYS, count: 1 }], { seed: `A${i}` }), flatland,
    ({ after: one }) => noted({ after: one }).lift.loads[0].trips === 2);
  assert.equal(inSlot(alone.after, 'pickup').length, 2);
});

test('when fewer come than there are seats, they go several times, and the hour counts it', () => {
  const four = [{ ...HIPS, count: 4 }],
    hourOf = (expected) => noted(play(liftOf(four, { sessionMin: 150, seed: 'L3', players: { expected } }), flatland));
  const [all, two] = [hourOf(4), hourOf(2)];
  assert.deepEqual([all.lift.loads[0].trips, two.lift.loads[0].trips], [1, 2]);
  assert.deepEqual([all.lift.loads[0].groups, two.lift.loads[0].groups], [4, 4]);
  assert.equal(two.lift.loads[0].enough, 3);
});

test('without anybody who takes men, nothing is drawn, and it is said', () => {
  const said = (flights) => draw(liftOf(flights), { terrain: flatland, state: blank(), tables }).refused.map(({ code }) => code);
  assert.ok(said([HOKUMS]).includes('NOBODY_CARRIES'));
  assert.ok(said([{ type: 'F-16C_50', count: 2 }]).includes('NOBODY_CARRIES'));
  assert.ok(said([]).includes('NOBODY_CARRIES'));
});

test('the AI takes its own men by its tasks, and the players theirs by the sentence', () => {
  const { after } = play(liftOf([HIPS, byAi(HIPS, 'transport')], { side: 'red' }), flatland);
  assert.deepEqual(carriages(after, tables).map(({ how, troops }) => [how, troops.length]), [['sentence', 2], ['ai', 2]]);
  const jobs = named(after, 'FLT-02').route.flatMap((_, i) => tasksAt(after, named(after, 'FLT-02').id, i)).map(({ task }) => task);
  assert.ok(jobs.includes('pickUp') && jobs.includes('dropOff'));
});

test('who takes nobody is told something else to do, and never strikes those who hold the place', () => {
  const team = [HIPS, HOKUMS, byAi({ type: 'Su-25', count: 2 }, 'support'), byAi({ type: 'MiG-29A', count: 2 }, 'cap')];
  seeds(4).forEach((seed) => {
    const { after } = play(liftOf(team, { side: 'red', seed, sessionMin: 150 }), flatland);
    const { flights } = noted({ after }).package, [hips, ...others] = flights;
    assert.equal(hips.role, 'transport');
    assert.ok(others.every(({ role }) => role !== 'transport'));
    others.filter(({ targetId }) => targetId).forEach(({ targetId }) =>
      assert.equal(groups(after).find(({ id }) => id === targetId).side, 'blue'));
  });
});

test('in a hard mission, a patrol is at the drop-off after the hour that the men have, and not before', () => {
  const late = seeds(8).map((seed) => play(liftOf([HIPS], { side: 'red', seed, difficulty: 'hard' }), flatland))
    .map(({ after }) => [noted({ after }).lift, inSlot(after, 'late')]).filter(([, patrols]) => patrols.length);
  assert.ok(late.length > 0);
  late.forEach(([{ byS, lateS }]) => assert.ok(lateS > byS && lateS < byS + 16 * 60, `${lateS} ${byS}`));
});

test('the same order gives the same mission again, and the next draw leaves nothing of the last one', () => {
  const order = liftOf([HIPS, HUEYS], { seed: 'L5' }), first = play(order, flatland), again = play(order, flatland, first.after);
  assert.deepEqual(contents(again.after), contents(first.after));
  const other = play({ ...order, genre: 'strike', players: { flights: [HIPS] } }, flatland, first.after);
  assert.deepEqual([ofPlayers(other.after).length, inSlot(other.after, 'pickup').length], [0, 0]);
  assert.ok(!groups(other.after).some(({ lateActivation }) => lateActivation), 'nobody waits to get off any more');
});

const lock = (g) => ({ op: 'set_group', input: { groupId: g.id, locked: true } });

test('a padlock on the men, or on those who hold the place, keeps it there in another mission', () => {
  const order = liftOf([HIPS], { seed: 'L6', side: 'red' }), first = play(order, terrain);
  const men = inSlot(first.after, 'pickup'), [holder] = inSlot(first.after, 'objective');
  const kept = play({ ...order, seed: 'other' }, terrain, apply(first.after, [lock(men[0])], terrain));
  assert.deepEqual(inSlot(kept.after, 'pickup').map(({ x, y }) => [x, y]), men.map(({ x, y }) => [x, y]));
  assert.equal(ofPlayers(kept.after)[0].values.troops.length, men.length);
  assert.ok(metres(noted(kept).lift.drop, noted(first).lift.drop) > 0);
  const held = play({ ...order, seed: 'other' }, terrain, apply(first.after, [lock(holder)], terrain));
  assert.deepEqual(noted(held).lift.drop, noted(first).lift.drop);
  assert.equal(inSlot(held.after, 'objective')[0].id, holder.id);
});

test('asked again, the men wait elsewhere and get off at the same place', () => {
  const order = liftOf([HIPS], { seed: 'L7', side: 'red' }),
    [first, again] = [{}, { pickup: 1 }].map((tries) => play(order, terrain, blank(), tries));
  assert.ok(metres(noted(first).lift.pickup, noted(again).lift.pickup) > 100);
  assert.ok(metres(noted(first).lift.drop, noted(again).lift.drop) < 1500);
});

test('troops of ours that somebody chose are those that the men join; the enemy is no place to take anybody', () => {
  const at = { x: 60324, y: 90484 }, force = (side) => ({ op: 'add_group', input: { side,
    country: side === 'red' ? 'CJTF Red' : 'CJTF Blue',
    units: [{ type: side === 'red' ? 'BMP-2' : 'M-2 Bradley' }], pos: at } });
  const withForce = (side) => { const state = apply(blank(), [force(side)], flatland); return [state, groups(state)[0].id]; };
  const [ours, groupId] = withForce('blue'), mission = play(liftOf([HUEYS], { objective: { groupId } }), flatland, ours);
  assert.ok(metres(noted(mission).lift.drop, at) < 1700);
  const [theirs, enemyId] = withForce('red');
  assert.deepEqual(refusals(play(liftOf([HUEYS], { objective: { groupId: enemyId } }), flatland, theirs)), ['NOT_FOR_GENRE']);
});

test('a flight of the AI that somebody holds keeps its men and its drop-off: nobody waits for one that does not come', () => {
  const byAi = { type: 'Mi-8MT', count: 2, crew: 'ai', role: 'transport' }, mine = { type: 'Ka-50', count: 2 };
  const order = liftOf([mine, byAi], { seed: 'L1', side: 'red', sessionMin: 120 });
  const { after } = play(order, flatland), { id } = named(after, 'FLT-02'), menOf = (state) => inSlot(state, 'pickup').map((g) => g.id);
  const held = apply(after, [{ op: 'set_group', input: { groupId: id, locked: true } }], flatland);
  const players = { flights: [mine, { groupId: id, crew: 'ai', role: 'transport' }] };
  const { after: again } = play({ ...order, seed: 'other', players }, flatland, held);
  assert.deepEqual(menOf(again), menOf(after));
  const counted = sentencesOf(again, tables).filter(({ recipe }) => recipe === 'troopsArrived');
  assert.deepEqual(counted.map(({ values }) => values.troops), [menOf(after)]);
});

/** A mission with two flights of players, and how it stands once something was done to it. */
const PAIR = [{ type: 'Mi-8MT', count: 2 }, { type: 'UH-1H', count: 2 }];
const done = (state, op, input) => apply(state, [{ op, input }], flatland);
const counters = (state) => sentencesOf(state, tables).filter(({ values }) => values.beforeS);
const problemsIn = (state) => sentencesOf(state, tables).flatMap((one) => problemsOf(state, one, null, tables)).map(({ code }) => code);

test('two flights of players are one success: three groups in four, whoever brings them; one flight alone counts its own', () => {
  const { after } = play(liftOf(PAIR, { seed: 'pair', side: 'red', difficulty: 'hard' }), flatland), { lift } = noted({ after });
  const team = sentencesOf(after, tables).find(({ recipe }) => recipe === 'troopsTogether'), its = ofPlayers(after);
  assert.deepEqual([team.values.groups, team.values.enough, lift.team.groups, lift.team.enough], [4, 3, 4, 3]);
  its.forEach(({ values }) => {
    assert.deepEqual([values.countedIn, values.points, values.beforeS, values.failed], [team.id, 0, undefined, undefined]);
    for (const name of ['text', 'lost', 'nobodyLeft', 'fallen']) assert.ok(values[name].startsWith(values.toMark), name);
  });
  const namesTeam = ({ values }) => refsOfValues(values).some(({ field }) => field === 'countedIn');
  assert.ok(!its.some(namesTeam), 'the number of a sentence is no group');
  assert.deepEqual(problemsIn(after), []);
  const fewer = done(after, 'delete_trigger', { sentenceId: its[1].id });
  const { values } = sentencesOf(fewer, tables).find(({ id }) => id === team.id);
  assert.deepEqual([values.groups, values.enough], [2, 2], 'a transport that goes takes its groups with it');
  assert.ok(!sentencesOf(play(liftOf([HIPS]), flatland).after, tables).some(({ recipe }) => recipe === 'troopsTogether'));
});

test('when H moves, the time limit, the patrol that comes after it and what is told of both move too; an hour of his own stays', () => {
  const { after } = play(liftOf([HIPS, { ...HIPS, crew: 'ai' }], { seed: 'hl', side: 'red', difficulty: 'hard' }), flatland);
  const { id } = named(after, 'FLT-01'), { byS } = noted({ after }), [late] = inSlot(after, 'late');
  assert.deepEqual(problemsIn(after), []);
  const delayed = done(after, 'set_start', { groupId: id, start: 'parkingCold', startS: 2700 });
  assert.deepEqual(problemsIn(delayed), ['DOWN_TOO_LATE']);
  const moved = done(delayed, 'set_team_hour', { groupId: id }), isS = noted({ after: moved }).byS;
  assert.ok(isS > byS + 600);
  assert.deepEqual(counters(moved).map(({ values }) => values.beforeS), [isS, isS]);
  assert.deepEqual([noted({ after: moved }).lift.byS, problemsIn(moved)], [isS, []]);
  const told = reasonsNow({ state: moved, terrain: null }, null, noted({ after: moved }).objective.why);
  const why = told.find(({ code }) => code === 'MEN_IN_TIME');
  assert.equal(why.params.atS, 28800 + isS);
  if (late) assert.equal(named(moved, late.name).route[0].etaS, late.route[0].etaS + isS - byS, 'the patrol sets off later');
  const [his, other] = counters(delayed), chosen = done(delayed, 'set_trigger', { sentenceId: his.id, values: { beforeS: 9000 } });
  const then = counters(done(chosen, 'set_team_hour', { groupId: id }));
  assert.deepEqual(then.map(({ id: one, values }) => [one, values.beforeS]), [[his.id, 9000], [other.id, isS]]);
});

test('a point that somebody moved, or a padlock: the flight of players finds its men and its drop-off where its route goes', () => {
  const order = liftOf([HIPS], { seed: 'moved', side: 'red' }), { after } = play(order, flatland), { id, route } = named(after, 'FLT-01');
  const moved = { groupId: id, index: 2, to: { x: route[2].x + 1200, y: route[2].y } };
  const changes = [['move_waypoint', moved], ['set_group', { groupId: id, locked: true }]];
  for (const [op, input] of changes) for (const seed of ['a', 'b', 'c']) {
    const players = { flights: [{ groupId: id }] }, held = done(after, op, input);
    const { after: again } = play({ ...order, seed, players }, flatland, held);
    const [{ flightId, from, to, troops }] = carriages(again, tables), its = groups(again).find((g) => g.id === flightId).route;
    [from, to].forEach((place) => assert.ok(Math.min(...its.slice(1, -1).map((p) => distance(p, place))) < 5, `${op} ${seed}`));
    assert.deepEqual(troops, inSlot(after, 'pickup').map((g) => g.id), 'the same men');
    assert.deepEqual(problemsIn(again), []);
  }
});

test('men whom somebody holds have one order to wait, where the next flight of the AI comes for them', () => {
  const order = liftOf([HIPS, { type: 'Mi-8MT', count: 3, crew: 'ai' }], { seed: 'kept', side: 'red' }), { after } = play(order, flatland);
  const held = inSlot(after, 'pickup').reduce((state, { id }) => done(state, 'set_group', { groupId: id, locked: true }), after);
  const { after: again, result } = play({ ...order, seed: 'other' }, flatland, held);
  assert.ok(!result.refused.some(({ code }) => /AI_CANNOT|NOT_ALLOWED|NEVER/.test(code)), JSON.stringify(result.refused));
  const { troops, from } = carriages(again, tables).find(({ how }) => how === 'ai');
  for (const men of troops) {
    const waits = tasksAt(again, men, 0).filter(({ task }) => task === 'waitForTransport');
    assert.equal(waits.length, 1);
    assert.ok(distance(waits[0].params.pos, from) < 1);
  }
});

test('a place or men that somebody moves by hand is said, for the players and for the AI; whoever goes is counted no more', () => {
  const { after } = play(liftOf([HIPS, { type: 'Mi-8MT', count: 4, crew: 'ai' }], { seed: 'hand', side: 'red' }), flatland);
  const [its] = ofPlayers(after), { to } = its.values;
  const arrived = sentencesOf(after, tables).find(({ recipe }) => recipe === 'troopsArrived');
  assert.equal(arrived.values.distanceM, 400, 'four aircraft do not land on one point');
  const away = done(after, 'set_trigger', { sentenceId: its.id, values: { to: { x: to.x + 5000, y: to.y } } });
  assert.deepEqual(problemsIn(away), ['ROUTE_MISSES_DROP']);
  const [first, ...rest] = arrived.values.troops, refs = [{ kind: 'group', id: first }];
  assert.ok(problemsIn(done(after, 'move_objects', { refs, byBearingDeg: 0, byDistanceM: 3000 })).includes('NOT_WHERE_IT_COMES'));
  const without = done(after, 'delete_objects', { refs, evenIfReferenced: true });
  const { values } = sentencesOf(without, tables).find(({ id }) => id === arrived.id);
  assert.deepEqual([values.troops, values.enough], [rest, undefined], 'the first one as any other');
});
