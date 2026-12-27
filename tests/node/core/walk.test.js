import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get, setIn } from '../../../src/core/lua.js';
import { indexOf } from '../../../src/core/walk.js';
import { smallStore } from './helpers.js';

const piecesOf = (state) => indexOf(state.docs.mission.root).pieces;
const tent = (i) => ({ side: 'red', country: 'USSR', type: 'FARP Tent', pos: { x: 1000 + 40 * i, y: 0 } });
const ops = (op, inputs) => ({ label: op, operations: inputs.map((input) => ({ op, input })) });

/** The small mission with this many tents, all in one list of the file. */
async function manyTents(count) {
  const scene = await smallStore();
  const { results } = scene.does(
    'apply_batch',
    ops(
      'add_static',
      Array.from({ length: count }, (_, i) => tent(i)),
    ),
  );
  return { ...scene, ids: results.map((r) => r.groupId) };
}

test('an operation makes one piece of the mission to read again, however long the list', async () => {
  const { store, does, ids } = await manyTents(150);
  const readAgain = (op, input) => {
    const before = new Set(piecesOf(store.state));
    does(op, input);
    return piecesOf(store.state).filter((piece) => !before.has(piece)).length;
  };
  assert.ok(piecesOf(store.state).length > 8);
  assert.equal(readAgain('add_static', tent(200)), 1);
  assert.equal(readAgain('move_objects', { refs: [{ kind: 'group', id: ids[70] }], byBearingDeg: 0, byDistanceM: 5 }), 1);
  assert.equal(readAgain('set_group', { groupId: ids[0], hiddenOnMap: true }), 1);
  assert.equal(readAgain('set_airbase', { airbaseId: 44, side: 'red' }), 0);
});

test('the pieces say where each group is, before and after others went away', async () => {
  const { store, does, ids } = await manyTents(80);
  const taken = [ids[0], ids[33], ids[79]];
  does('delete_objects', { refs: taken.map((id) => ({ kind: 'group', id })) });
  const { root } = store.state.docs.mission,
    index = indexOf(root);
  for (const { id, path, table } of index.all) {
    assert.equal(get(root, ...path), table);
    assert.equal(index.groups.get(id).table, table);
  }
  assert.ok(taken.every((id) => !index.groups.has(id)));
  store.undo();
  assert.ok(taken.every((id) => indexOf(store.state.docs.mission.root).groups.has(id)));
});

test('an id seen twice is found in one piece or in two', async () => {
  const { store, ids } = await manyTents(40);
  const { root } = store.state.docs.mission,
    withId = (at, id) => indexOf(setIn(root, [...indexOf(root).groups.get(ids[at]).path, 'groupId'], id)).repeated.group;
  assert.equal(indexOf(root).repeated.group.has(ids[0]), false);
  assert.equal(withId(1, ids[0]).has(ids[0]), true);
  assert.equal(withId(39, ids[0]).has(ids[0]), true);
});

test('a batch says what it changed, and not what only shares its dictionary', async () => {
  const { store, does } = await smallStore();
  const { diff } = does('apply_batch', {
    label: 'x',
    operations: [
      { op: 'set_briefing', input: { title: 'Another title' } },
      { op: 'set_group', input: { groupId: 5, hiddenOnMap: true } },
      { op: 'set_group', input: { groupId: 4, locked: true } },
      { op: 'delete_objects', input: { refs: [{ kind: 'group', id: 6 }] } },
      { op: 'add_static', input: tent(0) },
    ],
  });
  assert.deepEqual([diff.changed.sort(), diff.removed, diff.added.length], [[4, 5], [6], 1]);
  assert.ok(store.canUndo);
});
