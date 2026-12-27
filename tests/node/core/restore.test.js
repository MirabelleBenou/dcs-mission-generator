import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canRestore } from '../../../src/core/ops/restore.js';
import { groupById } from '../../../src/core/views.js';
import { sameTexts, smallStore, textsOf } from './helpers.js';

const CONVOY = 3;
const tanks = { side: 'red', country: 'USSR', pos: { x: 1000, y: 2000 }, units: [{ type: 'T-55', count: 3 }] };

test('a group goes back to the bytes of the file, whatever was done to it', async () => {
  const { store, does } = await smallStore(),
    original = textsOf(store.state);
  const lead = groupById(store.state, CONVOY).units[0].id;
  assert.equal(canRestore(store.state, CONVOY), false);
  does('move_objects', { refs: [{ kind: 'group', id: CONVOY }], byBearingDeg: 0, byDistanceM: 700 });
  does('set_group', { groupId: CONVOY, name: 'Column', orders: { alarm: 1 } });
  does('set_unit', { unitId: lead, skill: 'High' });
  does('add_unit', { groupId: CONVOY });
  assert.equal(canRestore(store.state, CONVOY), true);
  does('restore_group', { groupId: CONVOY });
  sameTexts(textsOf(store.state), original);
  assert.equal(canRestore(store.state, CONVOY), false);
  assert.deepEqual(store.state.meta.groups, {});
});

test('a group that changed side goes back to its country', async () => {
  const { store, does } = await smallStore(),
    { side, country } = groupById(store.state, 13);
  does('change_side', { groupId: 13, country: 'France' });
  does('restore_group', { groupId: 13 });
  const back = groupById(store.state, 13);
  assert.deepEqual([back.side, back.country, back.meta], [side, country, null]);
});

test('a drawn group goes back to the draw and is drawn again next time; one put by hand has nothing to go back to', async () => {
  const { store, does } = await smallStore(),
    meta = { source: 'generated', role: 'close', threatPoints: 2 };
  const { groupId } = does('add_group', { ...tanks, meta }),
    drawn = groupById(store.state, groupId);
  does('move_objects', { refs: [{ kind: 'group', id: groupId }], byBearingDeg: 90, byDistanceM: 300 });
  assert.equal(groupById(store.state, groupId).meta.touched, true);
  does('restore_group', { groupId });
  assert.deepEqual(groupById(store.state, groupId), drawn);
  const { groupId: mine } = does('add_group', tanks);
  does('move_objects', { refs: [{ kind: 'group', id: mine }], byBearingDeg: 90, byDistanceM: 300 });
  assert.equal(canRestore(store.state, mine), false);
});

test('a unit that went away comes back under another id if its own was given since', async () => {
  const { store, does } = await smallStore();
  const { groupId, unitIds } = does('add_group', { ...tanks, meta: { source: 'generated', role: 'close' } });
  does('delete_objects', { refs: [{ kind: 'unit', id: unitIds[2] }] });
  const other = does('add_group', { ...tanks, pos: { x: 3000, y: 2000 } });
  assert.ok(other.unitIds.includes(unitIds[2]));
  does('restore_group', { groupId });
  const back = groupById(store.state, groupId).units.map((unit) => unit.id);
  assert.equal(back.length, 3);
  assert.ok(back.every((id) => !other.unitIds.includes(id)));
});

test('an order changes alone; the other tasks of the group stay where they are', async () => {
  const { store, does } = await smallStore();
  const { groupId } = does('add_group', { ...tanks, orders: { roe: 2, alarm: 2 } });
  does('set_group', { groupId, orders: { alarm: 1 } });
  assert.deepEqual(groupById(store.state, groupId).orders, { roe: 2, alarm: 1 });
  does('set_group', { groupId, orders: { dispersalS: 600 } });
  assert.deepEqual(groupById(store.state, groupId).orders, { roe: 2, alarm: 1, dispersalS: 600 });
  assert.equal(groupById(store.state, groupId).route[0].tasks, 3);
});
