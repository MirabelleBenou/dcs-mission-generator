/** What a new sentence says before anybody changes it: already true, and about this mission. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { distance } from '../../../src/core/geo.js';
import { runOperation } from '../../../src/core/ops/registry.js';
import { groupById, groups, zones } from '../../../src/core/views.js';
import { proposalsFor } from '../../../src/core/triggers/proposals.js';
import { CALLING, FROM_THE_MAP, startOf, writingOf } from '../../../src/core/triggers/starts.js';
import { smallStore, tables } from '../core/helpers.js';
import { flatland } from '../engine/flatland.js';
import { EVERYTHING, blank, orderWith, play } from '../engine/mission_kit.js';
import { CONVOY, RESERVE, TARGET, inRealLua, playing } from './helpers.js';
import { NEVER, firstWithin, placeAt, trackOf } from './moving.js';

// those that carry something start from a group or a crate of the map, not from the list
const RECIPES = Object.keys(tables.triggerRecipes.recipes).filter((recipe) => !FROM_THE_MAP[recipe]);
const wish = { side: 'blue', language: 'fr' };
const run = (state, op, input) => runOperation({ state, terrain: null, tables }, op, input);
const written = (state, sentence) => run(state, 'apply_batch', { label: 'x', operations: writingOf(state, 'add_trigger', sentence) });
const drawn = (genre, seed, changes) => play(orderWith({ genre, seed, extras: EVERYTHING, ...changes }), flatland).after;
const GENRES = ['strike', 'support', 'interdiction', 'airDefence'];

test('in any drawn mission, each sentence that is offered can be written as it is, and there is nothing to say against it', () => {
  const lacks = {};
  for (const genre of GENRES)
    for (let seed = 0; seed < 12; seed++) {
      const state = drawn(genre, `S${seed}`);
      for (const recipe of RECIPES) {
        const { values, lacks: lack } = startOf({ state, tables }, recipe, wish);
        if (!values) lacks[recipe] = [...(lacks[recipe] ?? []), lack];
        else assert.deepEqual(written(state, { recipe, values }).warnings, [], `${genre} S${seed} ${recipe}`);
      }
    }
  // few missions have two forces face to face that no draw has put there
  delete lacks.fightWaits;
  const mayLack = ['convoyLeaves', 'ambush', 'threatSwitchedOff', 'troopsArrived', ...CALLING];
  assert.ok(Object.keys(lacks).every((recipe) => mayLack.includes(recipe)));
  const total = Object.values(lacks).flat().length;
  assert.ok(total < 0.15 * GENRES.length * 12 * (RECIPES.length - 1), `${total} sentences without a start`);
});

const noLua = inRealLua([]) === null && 'there is no Lua 5.1 here (pip install lupa)';
const FELT = /^a_(activate_group|out_text|end_mission|explosion|group_)/; // what somebody sees of a sentence

/** An ambush keeps silent and a convoy waits, from the first seconds. */
const holds = (at, name) => at < 10 && ['a_group_off', 'a_group_stop'].includes(name);

/** Everybody comes, everything is lost, every command is chosen, ten seconds after the start; then everybody has the time to go home. */
function busy(state) {
  const all = groups(state),
    ids = all.flatMap(({ id, units }) => [`group ${id}`, `half ${id}`, ...units.map((unit) => `unit ${unit.id}`)]);
  const inside = ['blue HELICOPTER', 'blue AIRPLANE', ...all.map(({ id }) => `group ${id}`)];
  const event = { inside, dead: [...ids, ...zones(state).map(({ id }) => `zone ${id}`)], flags: { MG_1: 1 } };
  return { until: 7200, drawn: 1, events: [{ at: 10, ...event, landed: all.flatMap(({ units }) => units.map(({ id }) => id)) }] };
}

test('in a real Lua, what is offered does nothing before its time, and something then', { skip: noLua }, () => {
  for (const genre of GENRES) {
    const state = drawn(genre, 'L1');
    const offered = RECIPES.map((recipe) => ({ recipe, ...startOf({ state, tables }, recipe, wish) })).filter(({ values }) => values);
    const ready = offered.map(({ recipe, values }) => ({ recipe, mission: written(state, { recipe, values }).state }));
    const logs = inRealLua(ready.flatMap(({ mission }) => [playing(mission, { until: 60 }), playing(mission, busy(mission))]));
    for (const [i, { recipe }] of ready.entries()) {
      const [quiet, late] = [logs[2 * i], logs[2 * i + 1]].map((log) => log.filter(([at, name]) => FELT.test(name) && !holds(at, name)));
      assert.equal(quiet.length > 0, recipe === 'messageAtStart', `${genre}, ${recipe}: ${JSON.stringify(quiet)}`);
      assert.ok(late.length > 0, `${genre}, ${recipe}: nothing happens`);
    }
  }
});

test('a strike: the end is about the objective, the patrol is what appears, and at the hour of the players', () => {
  const state = drawn('strike', 'S1'),
    { objective } = state.meta,
    start = (recipe) => startOf({ state, tables }, recipe, wish).values;
  const { target } = start('endMission');
  assert.equal(target.id, objective.group ?? objective.target);
  const near = start('playerNear'),
    called = groupById(state, near.spawnId);
  assert.deepEqual([called.side, called.players, called.meta.role], ['red', 0, 'patrol']);
  assert.equal(near.around.id, target.id);
  const { afterS } = start('reinforceAtTime'),
    [flight] = groups(state).filter(({ players }) => players);
  const over = Math.min(...flight.route.slice(1).map(({ etaS }) => etaS));
  assert.ok(afterS % 300 === 0 && afterS > over);
});

test('the command that switches a threat off has the name that the players know, or none', () => {
  const state = drawn('strike', 'N1');
  const text = (toldAs) => startOf({ state, tables }, 'threatSwitchedOff', { ...wish, toldAs }).values.menuText;
  assert.equal(
    text(() => 'SA-6'),
    'Couper : SA-6',
  );
  assert.equal(
    text(() => null),
    'Couper la menace',
  );
  assert.equal(text(undefined), 'Couper la menace');
});

test('an objective that the players hold is not what ends the mission', () => {
  const state = drawn('strike', 'N1'),
    [own] = groups(state).filter(({ side, category }) => side === 'red' && category === 'vehicle');
  const defended = { ...state, meta: { ...state.meta, objective: { group: own.id } } };
  const { target } = startOf({ state: defended, tables }, 'endMission', { side: 'red', language: 'fr' }).values;
  assert.equal(groupById(defended, target.id).side, 'blue');
});

test('the convoy that sets off is the column that the mission is about, not what guards it', () => {
  for (const seed of ['N1', 'N2', 'N3', 'N4']) {
    const state = drawn('interdiction', seed);
    assert.equal(startOf({ state, tables }, 'convoyLeaves', wish).values.groupId, state.meta.objective.group, seed);
  }
});

test('a place that is touched on the map becomes a zone, under a name that is free', async () => {
  const { store, does } = await smallStore();
  const spot = { kind: 'spot', name: 'Place', pos: { x: 1000, y: 2000 }, radiusM: 100 };
  const { values } = startOf({ state: store.state, tables }, 'playerNear', wish);
  const add = () => writingOf(store.state, 'add_trigger', { recipe: 'playerNear', values: { ...values, around: spot, distanceM: 900 } });
  for (const name of ['Place', 'Place-1']) {
    does('apply_batch', { label: 'x', operations: add() });
    const { around } = does('list_triggers', {}).sentences.at(-1).values;
    assert.equal(zones(store.state).find(({ id }) => id === around.id).name, name);
  }
});

test('nobody is there from the start: the distance shortens when the players stand close', async () => {
  const { store, does } = await smallStore();
  does('set_objective', { groupId: TARGET });
  const flights = () => groups(store.state).filter(({ side, category }) => side === 'blue' && ['plane', 'helicopter'].includes(category));
  const { x, y } = groupById(store.state, TARGET);
  const alone = { type: 'Mi-24P', count: 1, player: true, start: 'air', pos: { x: x + 6000, y }, role: 'cas' };
  does('add_flight', { side: 'blue', country: 'CJTF Blue', name: 'Close', route: [{ pos: { x: x + 9000, y }, altM: 300 }], ...alone });
  const { distanceM } = startOf({ state: store.state, tables }, 'playerNear', wish).values;
  const nearest = Math.min(...flights().flatMap(({ units }) => units.map((unit) => distance(unit, { x, y }))));
  assert.ok(distanceM < nearest && distanceM >= 500 && distanceM % 100 === 0, `${distanceM} ${nearest}`);
});

test('what already waits is the first to be called, and never twice', async () => {
  const { store, does } = await smallStore();
  const called = () => startOf({ state: store.state, tables }, 'reinforceAtTime', wish).values?.spawnId;
  const enemies = groups(store.state).filter(({ side, category }) => side === 'red' && category !== 'static');
  const waits = enemies.find(({ lateActivation }) => lateActivation);
  if (waits) assert.equal(called(), waits.id);
  const first = called();
  does('add_trigger', { recipe: 'reinforceAtTime', values: { spawnId: first } });
  assert.notEqual(called(), first);
  assert.equal(startOf({ state: store.state, tables }, 'reinforceMaybe', { ...wish, calls: CONVOY }).values.spawnId, CONVOY);
  assert.ok([CONVOY, RESERVE, TARGET].every((id) => groupById(store.state, id)));
});

test('an empty mission can only greet its players, and says what the other sentences lack', () => {
  const state = blank();
  const lacks = Object.fromEntries(RECIPES.map((recipe) => [recipe, startOf({ state, tables }, recipe, wish).lacks]));
  assert.deepEqual(lacks, {
    groupDestroyed: 'objective',
    playerNear: 'called',
    ambush: 'threat',
    reinforceAtTime: 'called',
    reinforceMaybe: 'called',
    reactToLosses: 'called',
    convoyLeaves: 'column',
    troopsArrived: 'lift',
    fightWaits: 'facing',
    flightLanded: 'flight',
    radioCommand: 'place',
    threatSwitchedOff: 'threat',
    messageAtStart: undefined,
    endMission: 'objective',
  });
});

test('after a draw, two or three sentences that suit it, each with a group of its own; once written they are no longer offered', () => {
  for (const genre of GENRES)
    for (let seed = 0; seed < 6; seed++) {
      let state = drawn(genre, `P${seed}`);
      const offered = proposalsFor({ state, tables }, wish);
      assert.ok(offered.length >= 2 && offered.length <= 3, `${genre} P${seed}: ${offered.length}`);
      assert.equal(offered.at(-1).recipe, 'endMission');
      const names = offered.flatMap(({ values }) => [values.spawnId, values.groupId]).filter(Boolean);
      assert.equal(new Set(names).size, names.length, `${genre} P${seed}`);
      for (const proposal of offered) {
        const written = run(state, 'add_trigger', proposal);
        assert.deepEqual(written.warnings, []);
        state = written.state;
      }
      assert.deepEqual(proposalsFor({ state, tables }, wish), []);
    }
});

test('a mission that the generator did not draw is offered nothing', async () => {
  assert.deepEqual(proposalsFor({ state: (await smallStore()).store.state, tables }, wish), []);
});

/** The convoy of a draw goes elsewhere: it starts further from the objective than what is around it. */
const convoyIn = (state) => groups(state).find(({ meta }) => meta?.slot === 'convoy');
const from = (state, group, recipe) => startOf({ state, tables, terrain: flatland }, recipe, { ...wish, calls: group.id }).values;
const flightIn = (state) => groups(state).find(({ players }) => players);
/** The first second at which a flight is within a distance of a place. */
const passes = (flight, place, metres) => firstWithin(trackOf(flight), () => place, metres, { until: 7200 });

test('« a player comes near » from a group is around this group: the first place of its road that the players pass, and it says so', () => {
  let onRoad = 0;
  for (const seed of ['T0', 'T1', 'T2', 'T3', 'T4', 'T5']) {
    const state = drawn('strike', seed),
      convoy = convoyIn(state);
    if (!convoy) continue;
    const objective = { kind: 'group', id: state.meta.objective.group },
      { around, spawnId, distanceM } = from(state, convoy, 'playerNear');
    assert.equal(spawnId, convoy.id);
    assert.notDeepEqual(around, objective);
    const place = around.pos ?? convoy;
    assert.ok(passes(flightIn(state), place, distanceM + 100) < NEVER, `${seed}: the players pass there`);
    if (around.kind === 'spot') {
      assert.equal(around.name, `la route de ${convoy.name}`);
      assert.ok(passes(flightIn(state), convoy, distanceM) === NEVER, `${seed}: where it starts, nobody passes`);
      onRoad++;
    } else assert.deepEqual(around, { kind: 'group', id: convoy.id });
    const { warnings } = written(state, { recipe: 'playerNear', values: from(state, convoy, 'playerNear') });
    assert.deepEqual(warnings, []);
    // from the tab, the objective stays what the sentence is about
    const usual = startOf({ state, tables }, 'playerNear', wish).values;
    if (state.meta.objective.group) assert.deepEqual(usual.around, objective);
  }
  assert.ok(onRoad > 0);
});

test('« a player comes near » from a group that nobody passes near is around where it starts', () => {
  const units = [{ type: 'BTR-80' }],
    convoy = { side: 'red', country: 'CJTF Red', units, name: 'FAR', pos: { x: 150000, y: 150000 } };
  const { state } = run(drawn('strike', 'T0'), 'add_group', { ...convoy, route: [{ pos: { x: 155000, y: 150000 }, speedKmh: 40 }] });
  const far = groups(state).find(({ name }) => name === 'FAR');
  assert.deepEqual(from(state, far, 'playerNear').around, { kind: 'group', id: far.id });
});

test('« at an hour » from a convoy that goes elsewhere: it is closer to the players than if they were over the objective first', () => {
  for (const seed of ['T0', 'T2', 'T3']) {
    const state = drawn('strike', seed),
      [flight, convoy] = [flightIn(state), convoyIn(state)].map(trackOf);
    const endS = flight.points.at(-1).t,
      hours = (fromS) => Array.from({ length: Math.ceil((endS - fromS) / 10) }, (_, i) => fromS + 10 * i);
    const closestM = (afterS) => Math.min(...hours(afterS).map((s) => distance(placeAt(flight, s), placeAt(convoy, s - afterS))));
    const { afterS } = from(state, convoyIn(state), 'reinforceAtTime'),
      usualS = startOf({ state, tables }, 'reinforceAtTime', wish).values.afterS;
    assert.ok(closestM(afterS) < closestM(usualS) - 10000, `${seed}: ${closestM(afterS)} m, ${closestM(usualS)} m`);
  }
});
