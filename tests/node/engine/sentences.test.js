/** Another draw, in a mission where somebody has written sentences: those on the objective follow it, the others say what they lost. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runOperation } from '../../../src/core/ops/registry.js';
import { distance } from '../../../src/core/geo.js';
import { groupById, groups, zones } from '../../../src/core/views.js';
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
  // nothing says that two seeds give two bridges: the next one is asked for beside another, the nearest that is not next to the first
  const [first] = state.meta.targets, apart = (b) => Math.hypot(b.x - first.x, b.y - first.y);
  const other = syria.bridges.filter((b) => apart(b) > 5000).toSorted((a, b) => apart(a) - apart(b))[0];
  const near = { x: Math.round(other.x), y: Math.round(other.y) };
  const { after } = play({ ...BRIDGE, seed: 'C', objective: { ...BRIDGE.objective, near } }, syria, written);
  const [bridge] = after.meta.targets, [{ values, zoneId, problems }] = listed(after);
  assert.ok(apart(bridge) > 1000, 'another bridge');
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

const calledIn = (state) => groupById(state, listed(state)[0].values.spawnId);

test('a group of the draw that only a sentence took in hand goes with it, and the sentence calls the one that has its part now', () => {
  for (const recipe of ['playerNear', 'reinforceAtTime', 'reactToLosses']) {
    const state = play(DEPOT, flatland).after, written = add(state, recipe, start(state, recipe)), old = calledIn(written);
    assert.ok(old.lateActivation && !old.meta.touched);
    const { after } = play({ ...DEPOT, seed: 'B' }, flatland, written), now = calledIn(after);
    assert.deepEqual([now.meta.slot, now.meta.role, now.category], [old.meta.slot, old.meta.role, old.category], recipe);
    assert.ok(now.lateActivation && !now.meta.touched && distance(now, old) > 1000, recipe);
    assert.ok(!groupById(after, old.id), 'the first one is gone');
    assert.deepEqual(groups(after).filter(({ lateActivation }) => lateActivation).map(({ id }) => id), [now.id]);
    assert.match(fates(written, after)[recipe], /^follows .*spawnId/);
    // it was no hand of the user: without its sentence, the group is as it was drawn
    const alone = apply(written, [{ op: 'delete_trigger', input: { sentenceId: listed(written)[0].id } }], flatland);
    assert.deepEqual(groupById(alone, old.id), groupById(state, old.id));
  }
});

test('a group that the user moved, set, renamed or locked stays, before or after the sentence that calls it: that is told', () => {
  const state = play(DEPOT, flatland).after, values = start(state, 'playerNear'), groupId = values.spawnId;
  const hands = {
    moved: { op: 'move_objects', input: { refs: [{ kind: 'group', id: groupId }], byBearingDeg: 0, byDistanceM: 40 } },
    set: { op: 'set_group', input: { groupId, hiddenOnMap: true } },
    renamed: { op: 'set_group', input: { groupId, name: 'MINE' } },
    locked: { op: 'set_group', input: { groupId, locked: true } },
  };
  const sentence = { op: 'add_trigger', input: { recipe: 'playerNear', values } };
  for (const [what, hand] of Object.entries(hands)) for (const operations of [[hand, sentence], [sentence, hand]]) {
    const written = apply(state, operations, flatland), { after } = play({ ...DEPOT, seed: 'B' }, flatland, written);
    assert.equal(calledIn(after).id, groupId, what);
    assert.deepEqual(fates(written, after), { playerNear: 'left spawnId' }, what);
  }
});

test('when the next draw has nobody for that part, the sentence says what it lacks', () => {
  const state = play(DEPOT, flatland).after, written = add(state, 'reinforceAtTime', start(state, 'reinforceAtTime'));
  assert.equal(calledIn(written).meta.role, 'patrol');
  const { after } = play({ ...DEPOT, seed: 'B', extras: { ...DEPOT.extras, patrols: false } }, flatland, written);
  assert.deepEqual([fates(written, after), codes(after)], [{ reinforceAtTime: 'gone spawnId' }, ['REFERENCE_GONE']]);
});

test('two sentences that call two groups call two others', () => {
  const state = play(DEPOT, flatland).after, called = groups(state).filter(({ meta }) => meta.role === 'patrol');
  assert.equal(called.length, 2);
  const written = called.reduce((now, { id }) => add(now, 'reinforceAtTime', { spawnId: id }), state);
  const { after } = play({ ...DEPOT, seed: 'B' }, flatland, written);
  const slotsOf = (now) => listed(now).map(({ values }) => groupById(now, values.spawnId).meta.slot);
  assert.deepEqual(slotsOf(after), slotsOf(written));
  assert.ok(listed(after).every(({ values }) => !called.some(({ id }) => id === values.spawnId)));
});

test('the hour that a sentence took from the routes is that of the new ones, the one that somebody typed is his', () => {
  const typedS = 4260;
  for (const recipe of ['endMission', 'reinforceAtTime']) {
    const state = play(DEPOT, flatland).after, values = start(state, recipe);
    const again = (afterS) => play({ ...DEPOT, seed: 'B' }, flatland, add(state, recipe, { ...values, afterS })).after;
    const after = again(values.afterS), [{ values: now }] = listed(after);
    const wanted = startOf({ state: after, tables }, recipe, { ...wish, calls: now.spawnId, fromTab: true }).values.afterS;
    assert.ok(now.afterS === wanted && wanted !== values.afterS, `${recipe}: ${values.afterS} s, then ${now.afterS} s for ${wanted} s`);
    assert.equal(listed(again(typedS))[0].values.afterS, typedS);
  }
});

test('the smoke of a draw and the fight that waits are its own, and nobody is told of them', () => {
  const order = orderWith({ genre: 'support', seed: 'A' });
  const { after: state } = play(order, flatland), { after } = play({ ...order, seed: 'B' }, flatland, state);
  const recipes = (one) => listed(one).map(({ recipe }) => recipe).sort();
  assert.deepEqual([state, after].map(recipes), [['fightWaits', 'radioCommand'], ['fightWaits', 'radioCommand']]);
  assert.deepEqual(sentencesAfterDraw(state, after, tables), []);
});

test('the number of a target that is gone is not given again while a sentence names it', () => {
  const target = { op: 'add_target', input: { kind: 'bridge', pos: { x: 0, y: 0 }, lengthM: 100, widthM: 10 } };
  const values = { target: { kind: 'target', id: 1 }, text: 'x', side: 'blue' };
  const one = add(apply(blank(), [target], null), 'groupDestroyed', values);
  const other = apply(one, [{ op: 'delete_objects', input: { refs: [values.target], evenIfReferenced: true } }, target], null);
  assert.deepEqual([other.meta.targets.map(({ id }) => id), codes(other)], [[2], ['REFERENCE_GONE']]);
});

test('a draw that leaves the objective where it was says of no sentence that it follows the new one', () => {
  let { after: state } = play(DEPOT, flatland);
  state = add(state, 'groupDestroyed', start(state, 'groupDestroyed'));
  const { after } = play(DEPOT, flatland, state);
  assert.notEqual(after.meta.objective.group, state.meta.objective.group, 'the group of the objective is a new one');
  assert.deepEqual(fates(state, after), {});
});

/** Men of the user, in a mission that was drawn, whom the flight of the draw takes somewhere. */
function withMen(state, { carriedBy, pos = { x: 60000, y: -60000 } }) {
  const men = { side: 'blue', country: 'CJTF Blue', name: 'HOM-1', pos, units: [{ type: 'Soldier M4', count: 8 }], spacingM: 8 };
  const put = apply(state, [{ op: 'add_group', input: men }], flatland), id = groups(put).find(({ name }) => name === 'HOM-1').id;
  const values = { flightId: carriedBy.id, troops: [id], to: { x: pos.x + 9000, y: pos.y } };
  return { id, state: add(put, 'troopsCarried', values) };
}

test('the men whom a flight of the draw takes go with the one that has its part in the next draw, and get off at the same place', () => {
  const { after: first } = play(DEPOT, flatland), { id, state } = withMen(first, { carriedBy: inSlot(first, 'flight1')[0] });
  const [before] = listed(state), places = (now) => before.groupIds.map((one) => groupById(now, one)).map(({ x, y }) => [x, y]);
  const { after, result } = play({ ...DEPOT, seed: 'B' }, flatland, state);
  const [{ values, groupIds, problems }] = listed(after), [flight] = inSlot(after, 'flight1');
  assert.notEqual(flight.id, before.values.flightId);
  assert.deepEqual([values.flightId, values.troops, values.to, groupIds], [flight.id, [id], before.values.to, before.groupIds]);
  assert.deepEqual(places(after), places(state));
  assert.ok(!problems.some(({ code }) => ['REFERENCE_GONE', 'FLIGHT_CHANGED', 'MEN_CHANGED'].includes(code)));
  assert.ok(!result.refused.some(({ code }) => code === 'DRAW_WITHOUT'));
});

test('when the next flight is no helicopter, the sentence says what it lost and the draw refuses nothing', () => {
  const { after: first } = play(DEPOT, flatland), { state } = withMen(first, { carriedBy: inSlot(first, 'flight1')[0] });
  const planes = { ...DEPOT, seed: 'B', players: { flights: [{ type: 'A-10A', count: 2 }] } };
  const { after, result } = play(planes, flatland, state);
  assert.deepEqual([codes(after), fates(state, after)], [['REFERENCE_GONE'], { troopsCarried: 'gone flightId' }]);
  assert.ok(!result.refused.some(({ code }) => code === 'DRAW_WITHOUT'));
});
