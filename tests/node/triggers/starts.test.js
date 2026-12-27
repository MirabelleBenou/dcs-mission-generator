/** What a new sentence says before anybody changes it: already true, and about this mission. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { distance } from '../../../src/core/geo.js';
import { runOperation } from '../../../src/core/ops/registry.js';
import { groupById, groups, zones } from '../../../src/core/views.js';
import { proposalsFor } from '../../../src/core/triggers/proposals.js';
import { CALLING, startOf, writingOf } from '../../../src/core/triggers/starts.js';
import { smallStore, tables } from '../core/helpers.js';
import { flatland } from '../engine/flatland.js';
import { EVERYTHING, blank, orderWith, play } from '../engine/mission_kit.js';
import { CONVOY, RESERVE, TARGET } from './helpers.js';

const RECIPES = Object.keys(tables.triggerRecipes.recipes);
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
  assert.ok(
    Object.keys(lacks).every((recipe) => ['convoyLeaves', 'ambush', 'threatSwitchedOff'].includes(recipe) || CALLING.includes(recipe)),
  );
  const total = Object.values(lacks).flat().length;
  assert.ok(total < 0.15 * GENRES.length * 12 * RECIPES.length, `${total} sentences without a start`);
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
