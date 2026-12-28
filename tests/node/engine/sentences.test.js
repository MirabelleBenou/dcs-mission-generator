/** Another draw, in a mission where somebody has written sentences: those on the objective follow it, the others say what they lost. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runOperation } from '../../../src/core/ops/registry.js';
import { zones } from '../../../src/core/views.js';
import { sentencesAfterDraw } from '../../../src/core/triggers/after_draw.js';
import { startOf } from '../../../src/core/triggers/starts.js';
import { flatland } from './flatland.js';
import { EVERYTHING, apply, blank, inSlot, orderWith, play, tables } from './mission_kit.js';
import { terrain as syria } from './theatre.js';

const wish = { side: 'blue', language: 'fr' };
const DEPOT = orderWith({ seed: 'A', objective: { kind: 'depot' }, extras: EVERYTHING });
const BRIDGE = orderWith({ seed: 'A', objective: { kind: 'bridge' }, extras: EVERYTHING });

const add = (state, recipe, values) => apply(state, [{ op: 'add_trigger', input: { recipe, values } }], flatland);
const start = (state, recipe) => startOf({ state, tables }, recipe, wish).values;
const listed = (state) => runOperation({ state, terrain: null, tables }, 'list_triggers', {}).sentences;
const codes = (state) => listed(state).flatMap(({ problems }) => problems.map(({ code }) => code));
const fates = (before, after) => Object.fromEntries(
  sentencesAfterDraw(before, after, tables).map(({ recipe, fate, fields }) => [recipe, `${fate} ${fields}`]));

test('a sentence on the objective is on that of the next draw, one on another group that is gone says so, the draw refuses nothing', () => {
  let { after: state } = play(DEPOT, flatland);
  for (const recipe of ['groupDestroyed', 'endMission', 'ambush']) state = add(state, recipe, start(state, recipe));
  const { after, result } = play({ ...DEPOT, seed: 'B' }, flatland, state);
  const goal = { kind: 'group', id: after.meta.objective.group };
  assert.notEqual(goal.id, state.meta.objective.group);
  assert.deepEqual(listed(after).filter(({ values }) => values.target).map(({ values }) => values.target), [goal, goal]);
  assert.deepEqual(codes(after), ['REFERENCE_GONE'], 'the ambush alone');
  assert.deepEqual(fates(state, after), { groupDestroyed: 'follows target', endMission: 'follows target', ambush: 'gone groupId' });
  assert.ok(!result.refused.some(({ code }) => code === 'DRAW_WITHOUT'));
  assert.deepEqual(sentencesAfterDraw(after, after, tables), []);
});

test('what else a sentence on the objective names of the last draw is what has the same part in the next one', () => {
  const state = play(DEPOT, flatland).after, [flight] = inSlot(state, 'flight1');
  const target = { kind: 'group', id: state.meta.objective.group };
  const written = add(state, 'flightLanded', { flightId: flight.id, around: target, text: 'x' });
  const { after } = play({ ...DEPOT, seed: 'B' }, flatland, written);
  const [{ values, problems }] = listed(after);
  assert.deepEqual([values.around.id, values.flightId], [after.meta.objective.group, inSlot(after, 'flight1')[0].id]);
  assert.ok(!problems.some(({ code }) => code === 'REFERENCE_GONE'));
});

test('from one bridge to another, the zone of the sentence goes there too', () => {
  const state = play(BRIDGE, syria).after, at = { kind: 'target', id: state.meta.objective.target };
  const written = apply(state, [{ op: 'add_trigger', input: { recipe: 'radioCommand', values: { at, menuText: 'x' } } }], syria);
  const { after } = play({ ...BRIDGE, seed: 'C' }, syria, written);
  const [bridge] = after.meta.targets, [{ values, zoneId, problems }] = listed(after);
  assert.ok(Math.hypot(bridge.x - state.meta.targets[0].x, bridge.y - state.meta.targets[0].y) > 1000, 'another bridge');
  assert.deepEqual([values.at, problems], [{ kind: 'target', id: bridge.id }, []]);
  const { x, y } = zones(after).find(({ id }) => id === zoneId);
  assert.deepEqual([x, y], [bridge.x, bridge.y]);
});

test('no condition of DCS sees a runway destroyed: the sentence stays as it was and says it, the draw does not', () => {
  const state = play(DEPOT, flatland).after, written = add(state, 'groupDestroyed', start(state, 'groupDestroyed'));
  const { after, result } = play({ ...DEPOT, seed: 'B', objective: { kind: 'runway' } }, flatland, written);
  assert.ok(after.meta.objective.target);
  assert.deepEqual([fates(written, after), codes(after)], [{ groupDestroyed: 'gone target' }, ['REFERENCE_GONE']]);
  assert.ok(!result.refused.some(({ code }) => code === 'DRAW_WITHOUT'));
});

test('a group that a sentence calls stays where it was: far from the new objective, that is told', () => {
  const state = play(DEPOT, flatland).after, written = add(state, 'playerNear', start(state, 'playerNear'));
  const { after } = play({ ...DEPOT, seed: 'B' }, flatland, written);
  assert.deepEqual(fates(written, after), { playerNear: 'left spawnId' });
});

test('the smoke of a draw is its own, and nobody is told of it', () => {
  const order = orderWith({ genre: 'support', seed: 'A' });
  const { after: state } = play(order, flatland), { after } = play({ ...order, seed: 'B' }, flatland, state);
  assert.ok(listed(state).length === 1 && listed(after).length === 1);
  assert.deepEqual(sentencesAfterDraw(state, after, tables), []);
});

test('the number of a target that is gone is not given again while a sentence names it', () => {
  const target = { op: 'add_target', input: { kind: 'bridge', pos: { x: 0, y: 0 }, lengthM: 100, widthM: 10 } };
  const values = { target: { kind: 'target', id: 1 }, text: 'x', side: 'blue' };
  const one = add(apply(blank(), [target], null), 'groupDestroyed', values);
  const other = apply(one, [{ op: 'delete_objects', input: { refs: [values.target], evenIfReferenced: true } }, target], null);
  assert.deepEqual([other.meta.targets.map(({ id }) => id), codes(other)], [[2], ['REFERENCE_GONE']]);
});
