/** What a flight attacks goes away: which tasks lose their target, and who could be attacked instead. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupById, tasksAt } from '../../../src/core/views.js';
import { createStore } from '../../../src/core/store.js';
import { aimedAt, attacksOn, othersNear } from '../../../src/ui/retarget.js';
import { blank, tables } from '../engine/mission_kit.js';
import { flatland } from '../engine/flatland.js';

/** Two flights; tanks that the first one attacks, whole and by their first vehicle; others farther and closer, and friends beside. */
function front() {
  const store = createStore(blank(), { terrain: flatland, tables });
  const run = (op, input) => {
    const result = store.run(op, input, op);
    assert.ok(result.ok, JSON.stringify(result.error));
    return result;
  };
  const flight = (type, role) => run('add_flight', { side: 'blue', country: 'CJTF Blue', type, count: 2, role, player: true,
    start: 'air', pos: { x: 0, y: 0 }, route: [{ pos: { x: 20000, y: 0 } }] }).groupId;
  const tanks = (y, side, country) =>
    run('add_group', { side, country, pos: { x: 20000, y }, units: [{ type: 'T-55', count: 2 }] }).groupId;
  const one = flight('F-4E-45MC', 'cas'), two = flight('F-15C', 'escort');
  const [site, far, near] = [0, 3000, 1000].map((y) => tanks(y, 'red', 'USSR'));
  tanks(300, 'blue', 'CJTF Blue');
  const unitId = groupById(store.state, site).units[0].id;
  run('add_task', { groupId: one, index: 1, task: 'attackGroup', params: { targetId: site } });
  run('add_task', { groupId: one, index: 1, task: 'attackUnit', params: { unitId } });
  run('add_task', { groupId: two, index: 1, task: 'escort', params: { targetId: one } });
  return { store, run, one, two, site, far, near, unitId };
}
const group = (id) => [{ kind: 'group', id }];

test('a group that goes takes with it the target of those that attack it, whole or one of its vehicles; an escort is no attack', () => {
  const { store: { state }, one, site, far, unitId } = front();
  assert.deepEqual(attacksOn(state, group(site)).map(({ groupId, job, field }) => [groupId, job, field]),
    [[one, 'attackGroup', 'targetId'], [one, 'attackUnit', 'unitId']]);
  assert.deepEqual(attacksOn(state, [{ kind: 'unit', id: unitId }]).map(({ job }) => job), ['attackUnit']);
  assert.deepEqual([attacksOn(state, group(far)), attacksOn(state, group(one))], [[], []]);
});

test('the enemy that is the closest to the objective comes first; to what goes away, when that is the objective', () => {
  const { store, run, site, far, near } = front(), refs = group(site), attacks = attacksOn(store.state, refs);
  const found = () => othersNear(store.state, refs, attacks).map(({ group: { id }, distanceM, isObjective }) =>
    [id, Math.round(distanceM / 100) * 100, isObjective]);
  assert.deepEqual(found(), [[near, 1000, false], [far, 3000, false]]);
  run('set_objective', { groupId: far });
  assert.deepEqual(found(), [[far, 0, true], [near, 2000, true]]);
});

test('the same tasks on another target, and nothing names what goes away any more', () => {
  const { store, run, one, site, near } = front(), attacks = attacksOn(store.state, group(site)), other = groupById(store.state, near);
  run('apply_batch', { label: 'x', operations: [...aimedAt(attacks, other), { op: 'delete_objects', input: { refs: group(site) } }] });
  const named = tasksAt(store.state, one, 1).map(({ params }) => params.targetId ?? params.unitId).filter(Boolean);
  assert.deepEqual(named, [near, other.units[0].id]);
});

test('a SEAD flight is given a group with a radar, if one is left, though others are closer', () => {
  const { store, run, site } = front();
  const sead = run('add_flight', { side: 'blue', country: 'CJTF Blue', type: 'F-16C_50', count: 2, role: 'sead', player: true,
    start: 'air', pos: { x: 0, y: 0 }, route: [{ pos: { x: 20000, y: 0 } }] }).groupId;
  const radar = run('add_group', { side: 'red', country: 'USSR', pos: { x: 20000, y: 30000 },
    units: [{ type: 'Kub 1S91 str', count: 1 }] }).groupId;
  run('add_task', { groupId: sead, index: 1, task: 'attackGroup', params: { targetId: site } });
  const attacks = attacksOn(store.state, group(site)).filter(({ groupId }) => groupId === sead);
  assert.equal(othersNear(store.state, group(site), attacks)[0].group.id, radar);
});
