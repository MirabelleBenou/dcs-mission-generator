/**
 * What is offered in a mission where flights work together: Mirages keep the sky, Phantoms open the way, Falcons hunt radars, and the Hinds
 * of the players come last. A sentence is about the right ones, at an hour when they are there.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SESSION } from '../../../src/core/limits.js';
import { runOperation } from '../../../src/core/ops/registry.js';
import { teamOf } from '../../../src/core/team.js';
import { groupById, groups } from '../../../src/core/views.js';
import { proposalsFor } from '../../../src/core/triggers/proposals.js';
import { happens, startOf } from '../../../src/core/triggers/starts.js';
import { tables } from '../core/helpers.js';
import { flatland } from '../engine/flatland.js';
import { EVERYTHING, orderWith, play } from '../engine/mission_kit.js';
import { terrain as syria } from '../engine/theatre.js';
import { inRealLua } from './helpers.js';
import { NEVER, firstWithin, placeAt, played, run, trackOf } from './moving.js';

const noLua = inRealLua([]) === null && 'there is no Lua 5.1 here (pip install lupa)';
const wish = { side: 'blue', language: 'fr' };
const UNTIL_S = 5400;
const FIVE_MINUTES_S = 300;
const HINDS = { type: 'Mi-24P', count: 4, role: 'strike' };
const OTHERS = [
  { type: 'Mirage-F1CE', count: 2, role: 'cap' },
  { type: 'F-4E-45MC', count: 2, role: 'strike' },
  { type: 'F-16C_50', count: 2, role: 'sead' },
];
const byAi = (flight) => ({ ...flight, crew: 'ai' });
const byPlayers = (flight) => flight;

function together(genre, seed, crew = byAi, changes = {}) {
  const players = { flights: [...OTHERS.map(crew), HINDS] };
  return play(orderWith({ genre, seed, period: 'modern', sessionMin: 90, extras: EVERYTHING, players, ...changes }), syria).after;
}

const teamIn = (state) => teamOf(state, groups(state));
const leadIn = (state) => teamIn(state).members.find(({ atS, crew }) => crew === 'players' && atS === teamIn(state).atS).group;
const fightersIn = (state) => groups(state).find(({ side, category }) => side === 'red' && category === 'plane');
const offered = (state) => proposalsFor({ state, tables }, wish);
const startIn = (state, recipe, more) => startOf({ state, tables }, recipe, { ...wish, ...more }).values;
const objectiveIn = (state) => {
  const { objective, targets } = state.meta;
  return groupById(state, objective.group) ?? targets.find(({ id }) => id === objective.target);
};

/** The same mission, with other hours in the notes of the draw. */
function withHours(state, change) {
  const { generator } = state.meta,
    { summary } = generator;
  const flights = summary.package.flights.map((flight) => ({ ...flight, ...change(flight) }));
  return {
    ...state,
    meta: { ...state.meta, generator: { ...generator, summary: { ...summary, package: { ...summary.package, flights } } } },
  };
}

test('fighters that come later find somebody of ours, who is there for five more minutes at least', { skip: noLua }, () => {
  for (const genre of ['support', 'interdiction'])
    for (const crew of [byAi, byPlayers])
      for (const seed of ['T0', 'T1', 'T2']) {
        const state = together(genre, seed, crew),
          fighters = fightersIn(state);
        for (const recipe of ['reinforceMaybe', 'reinforceAtTime']) {
          const values = startIn(state, recipe, { calls: fighters.id });
          const { at } = played(state, recipe, values, 'a_activate_group', { until: UNTIL_S, drawn: 1 });
          // they set off then; how close they come is worked out from their way
          const track = trackOf(fighters),
            away = (s) => Math.hypot(...['x', 'y'].map((axis) => placeAt(track, track.points[0].t + s)[axis] - objectiveIn(state)[axis]));
          const flown = Array.from({ length: track.points.at(-1).t - track.points[0].t }, (_, s) => s);
          const closestS = at + flown.reduce((best, s) => (away(s) < away(best) - 1 ? s : best));
          const there = teamIn(state).members.filter(({ role, crew: who }) => role === 'cap' || who === 'players');
          const isThere = ({ onStationS, untilS }) => onStationS <= closestS + 60 && closestS + FIVE_MINUTES_S <= untilS + 60;
          assert.ok(there.some(isThere), `${genre} ${seed} ${recipe}: they come at ${Math.round(closestS / 60)} min`);
        }
      }
});

test('when nobody is there to meet them, later fighters are not offered', () => {
  const state = together('support', 'T0'),
    { atS } = teamIn(state);
  const calls = (from) => offered(from).some(({ values }) => values.spawnId === fightersIn(state).id);
  assert.ok(calls(state));
  // our fighters leave before theirs can come, and the Hinds are over the objective for four minutes
  const gone = withHours(state, ({ role, crew }) =>
    role === 'cap' ? { startS: 0, takeOffS: 60, onStationS: 300, untilS: 900 } : crew === 'players' && { untilS: atS + 240 },
  );
  assert.ok(!calls(gone));
});

test('fighters that answer to losses are offered as long as somebody is still there to meet them', () => {
  const state = together('support', 'T0'),
    answers = (delayS) => happens({ state, tables }, { ...startIn(state, 'reactToLosses'), spawnId: fightersIn(state).id, delayS }, wish);
  // the Mirages stay twenty minutes after H, and fighters are a dozen minutes away
  assert.deepEqual([answers(60), answers(1200)], [true, false]);
});

/** The fight of a close support wakes two groups of its own. */
const withoutItsFight = (state) => run(state, 'list_triggers', {}).sentences.filter(({ recipe }) => recipe === 'fightWaits')
  .reduce((from, { id }) => run(from, 'delete_trigger', { sentenceId: id }).state, state);

test('a surprise is for the players that the planes open the way for, not for the planes', { skip: noLua }, () => {
  const DONE = { ambush: 'a_group_on', playerNear: 'a_activate_group' };
  let spoiled = 0;
  for (const genre of ['strike', 'support', 'interdiction', 'airDefence'])
    for (const seed of ['T0', 'T1', 'T2']) {
      const state = withoutItsFight(together(genre, seed)),
        lead = trackOf(leadIn(state));
      for (const { recipe, values } of offered(state).filter(({ recipe }) => DONE[recipe])) {
        const about = values.around ?? { kind: 'group', id: values.groupId },
          thing = about.kind === 'group' ? trackOf(groupById(state, about.id)) : null;
        const placeOf = (s) => (thing ? placeAt(thing, s) : objectiveIn(state));
        const met = firstWithin(lead, placeOf, values.distanceM, { from: 2, until: UNTIL_S }),
          { at } = played(state, recipe, values, DONE[recipe], { until: UNTIL_S });
        assert.ok(met !== NEVER && Math.abs(at - met) <= 1, `${genre} ${seed} ${recipe}: at ${at} s, the players come at ${met} s`);
        const anybody = Object.fromEntries(Object.entries(values).filter(([field]) => !['flightId', 'aircraft'].includes(field)));
        spoiled += played(state, recipe, anybody, DONE[recipe], { until: UNTIL_S }).at < met - 60;
      }
    }
  assert.ok(spoiled > 6, 'watching the whole side, it would go off for the planes');
});

test('alone, players are « a player », and it stays true for a flight that is added later', () => {
  const state = play(orderWith({ genre: 'strike', seed: 'T0', extras: EVERYTHING }), flatland).after;
  for (const recipe of ['ambush', 'playerNear']) assert.equal(startIn(state, recipe).flightId, undefined);
});

test('helicopters behind planes are « one of our helicopters »; when that does not tell them apart, their flight is named', () => {
  const watches = ({ flightId, aircraft }) => ({ flightId, aircraft });
  const state = together('strike', 'T0');
  assert.deepEqual(watches(startIn(state, 'ambush')), { flightId: undefined, aircraft: 'helicopter' });
  const { traps, values, sentenceId, state: said } = run(state, 'add_trigger', { recipe: 'ambush', values: startIn(state, 'ambush') });
  assert.ok(traps.includes('WATCHES_HELICOPTERS') && !traps.includes('WATCHES_THE_SIDE'));
  // a flight says more than a kind of aircraft
  const lead = leadIn(state).id,
    named = run(said, 'set_trigger', { sentenceId, values: { flightId: lead } });
  assert.deepEqual(watches({ ...named.values }), { flightId: lead, aircraft: undefined });
  assert.ok(values.aircraft && named.traps.includes('WATCHES_ONE_FLIGHT'));
  // Phantoms of the players behind an escort: planes, all of them
  const flights = [{ type: 'F-4E-45MC', count: 2, role: 'strike' }, byAi({ type: 'F-15C', count: 2, role: 'escort' })];
  const planes = ['strike', 'support', 'interdiction', 'airDefence'].flatMap((genre) =>
    ['T0', 'T1', 'T2'].map((seed) => together(genre, seed, byAi, { players: { flights } })),
  );
  const kinds = planes.map((one) => watches(startIn(one, 'playerNear')));
  assert.ok(kinds.every(({ aircraft }) => !aircraft) && kinds.some(({ flightId }) => flightId));
});

test('« one of our helicopters » goes off for a helicopter, of the AI too, and never for a plane', { skip: noLua }, () => {
  const state = together('strike', 'T0'),
    objective = objectiveIn(state);
  const values = { ...startIn(state, 'playerNear'), flightId: undefined, aircraft: 'helicopter', distanceM: 3000 };
  const given = Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
  const passes = (kind) => [
    {
      group: 9001,
      side: 'blue',
      kind,
      late: false,
      units: [{ id: 9001, dx: 0, dy: 0 }],
      points: [-20000, 20000].map((dx, i) => ({ x: objective.x + dx, y: objective.y, t: 600 * i })),
    },
  ];
  const at = (kind) => played(state, 'playerNear', given, 'a_activate_group', { until: 700, tracks: passes(kind) }).at;
  assert.equal(at('AIRPLANE'), NEVER);
  assert.ok(Math.abs(at('HELICOPTER') - 255) <= 1);
});

test('fighters are not sent to helicopters that nobody covers; planes of players can meet them', () => {
  const planeCalled = (state) =>
    offered(state).some(({ values: { spawnId } }) => spawnId && groupById(state, spawnId).category === 'plane');
  const [, PHANTOMS, FALCONS] = OTHERS;
  let [covered, flown] = [0, 0];
  for (const seed of ['T0', 'T1', 'T2', 'T3']) {
    assert.ok(
      !planeCalled(together('support', seed, byAi, { players: { flights: [byAi(PHANTOMS), HINDS] } })),
      `${seed}: Phantoms of the AI`,
    );
    assert.ok(!planeCalled(together('support', seed, byAi, { players: { flights: [HINDS] } })), `${seed}: Hinds alone`);
    covered += planeCalled(together('support', seed));
    flown += planeCalled(together('support', seed, byAi, { players: { flights: [FALCONS, HINDS] } }));
  }
  assert.ok(covered > 0 && flown > 0, 'with Mirages in the sky, or Falcons of the players, they come');
});

test('the mission does not end before everybody has landed, the time spent over the objective counted', () => {
  for (const genre of ['strike', 'airDefence'])
    for (const changes of [{}, { players: { flights: [HINDS] } }]) {
      const state = together(genre, 'T1', byAi, changes),
        players = groups(state).filter((group) => group.players);
      const landedS = (group) => group.route.at(-1).etaS + (group.players ? SESSION.helicopter.overMin * 60 : 0);
      const team = teamIn(state)?.members.map(({ group }) => group) ?? players,
        lastS = Math.max(...team.map(landedS));
      const { afterS } = offered(state).find(({ recipe }) => recipe === 'endMission').values;
      // alone, a flight may have hours that leave no time to start the engines: ten minutes more
      const most = lastS + 2 * FIVE_MINUTES_S + (team.length > 1 ? 0 : 2 * FIVE_MINUTES_S);
      assert.ok(afterS >= lastS + FIVE_MINUTES_S && afterS < most, `${genre}: ${afterS} s, landed at ${lastS} s`);
    }
});

test('a flight alone: reinforcements come as it is over the objective, the time to start the engines counted once', () => {
  for (const seed of ['T0', 'T1', 'T2']) {
    const state = play(orderWith({ genre: 'support', seed, extras: EVERYTHING }), flatland).after,
      place = objectiveIn(state);
    const [flight] = groups(state).filter(({ players }) => players),
      away = ({ x, y }) => Math.hypot(x - place.x, y - place.y),
      over = flight.route.toSorted((a, b) => away(a) - away(b))[0].etaS;
    const hourOf = ({ id }) => startIn(state, 'reinforceAtTime', { calls: id }).afterS,
      patrol = groups(state).find(({ meta }) => meta?.role === 'patrol');
    assert.ok(hourOf(patrol) >= over && hourOf(patrol) < over + FIVE_MINUTES_S, `${seed}: ${hourOf(patrol)} s, over at ${over} s`);
    // fighters have to come from far behind: they appear sooner, and are there with the flight
    const [start, onStation] = fightersIn(state).route,
      they = hourOf(fightersIn(state)) + onStation.etaS - start.etaS;
    assert.ok(they <= over && they > over - 3 * FIVE_MINUTES_S, `${seed}: they come at ${they} s, over at ${over} s`);
  }
});

/** How a mission is changed by hand after its draw. */
const change = (state, op, input) => runOperation({ state, terrain: null, tables }, op, input).state;

test('a flight that leaves on the next day: the end of the mission is not offered, and the others still are', () => {
  for (const seed of ['T0', 'T1', 'T2']) {
    const state = play(orderWith({ seed, extras: EVERYTHING }), flatland).after,
      [flight] = groups(state).filter(({ players }) => players);
    const later = change(state, 'set_start', { groupId: flight.id, start: flight.route[0].type, startS: 23 * 3600 + 1200 });
    const recipes = offered(later).map(({ recipe }) => recipe);
    assert.ok(recipes.length > 0 && !recipes.includes('endMission'), `${seed}: ${recipes}`);
    assert.deepEqual(startOf({ state: later, tables }, 'endMission', wish), { lacks: 'hour' });
  }
});

test('the end of the mission waits for a flight of the AI that is alone, and for players whom somebody adds to a team', () => {
  const endIn = (state) => startIn(state, 'endMission').afterS;
  const lastS = ({ route }) => route.at(-1).etaS;
  const alone = play(orderWith({ genre: 'strike', seed: 'T1', players: { flights: [byAi(HINDS)] } }), syria).after,
    [ai] = groups(alone).filter(({ side, category }) => side === 'blue' && category === 'helicopter');
  assert.ok(!ai.players && endIn(alone) >= lastS(ai) + FIVE_MINUTES_S, `${endIn(alone)} s, landed at ${lastS(ai)} s`);

  const state = together('strike', 'T1'),
    [home] = leadIn(state).route;
  const to = (km) => ({ pos: { x: home.x + km * 1000, y: home.y }, altM: 300, altRef: 'AGL', speedKmh: 180 });
  const route = [30, 60, 30, 90, 3, 60].map(to);
  const flight = { side: 'blue', country: 'USA', type: 'UH-1H', count: 1, player: true, name: 'ADDED', role: 'transport' };
  const added = change(state, 'add_flight', { ...flight, start: 'air', pos: { x: home.x, y: home.y }, route }),
    theirs = groups(added).find(({ name }) => name === 'ADDED');
  assert.ok(lastS(theirs) > endIn(state), 'they come back after the others');
  assert.ok(endIn(added) >= lastS(theirs) + FIVE_MINUTES_S, `${endIn(added)} s, landed at ${lastS(theirs)} s`);
});
