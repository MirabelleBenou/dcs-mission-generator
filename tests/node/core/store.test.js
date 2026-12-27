import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupById, groups } from '../../../src/core/views.js';
import { listOperations, runOperation } from '../../../src/core/ops/registry.js';
import { smallStore, tables, textsOf, undoesAll } from './helpers.js';

const TANKS = { side: 'red', country: 'USSR', pos: { x: 0, y: 0 }, units: [{ type: 'T-55', count: 3 }] };
const convoy = { refs: [{ kind: 'group', id: 3 }] };

test('an operation is one step of undo, with its label', async () => {
  const { store, does } = await smallStore();
  const before = textsOf(store.state);
  assert.deepEqual([store.canUndo, store.canRedo, store.undoLabel], [false, false, null]);
  const { groupId } = does('add_group', TANKS);
  store.run('move_objects', { ...convoy, byBearingDeg: 0, byDistanceM: 100 }, 'Move the convoy');
  assert.equal(store.undoLabel, 'Move the convoy');
  assert.equal(store.undo(), true);
  assert.equal(store.redoLabel, 'Move the convoy');
  assert.ok(groupById(store.state, groupId));
  const kept = store.state;
  assert.equal(store.redo(), true);
  assert.notEqual(store.state, kept);
  undoesAll(store, before);
  assert.equal(store.undo(), false);
  while (store.redo());
  assert.equal(store.canRedo, false);
});

test('what follows an undo closes the way forward', async () => {
  const { store, does } = await smallStore();
  does('add_group', TANKS);
  store.undo();
  does('add_group', { ...TANKS, name: 'Other' });
  assert.equal(store.canRedo, false);
});

test('a refusal is an answer, with a code and its values, and changes nothing', async () => {
  const { store, refuses } = await smallStore();
  assert.deepEqual(refuses('delete_objects', { refs: [{ kind: 'group', id: 999 }] }, 'NOT_FOUND'), { kind: 'group', id: 999 });
  refuses('no_such_thing', {}, 'UNKNOWN_OPERATION');
  assert.equal(store.canUndo, false);
});

test('an input is checked against its schema: what is unknown, missing or wrong is refused by its place', async () => {
  const { refuses } = await smallStore();
  assert.equal(refuses('add_group', { ...TANKS, colour: 'green' }, 'UNKNOWN_FIELD').field, 'colour');
  assert.equal(refuses('add_group', { ...TANKS, units: [{ type: 'T-55', size: 3 }] }, 'UNKNOWN_FIELD').field, 'units[0].size');
  assert.equal(refuses('add_group', { side: 'red', country: 'USSR', pos: { x: 0, y: 0 } }, 'MISSING_FIELD').field, 'units');
  assert.equal(refuses('add_group', { ...TANKS, pos: { x: NaN, y: 0 } }, 'BAD_VALUE').field, 'pos.x');
  assert.equal(refuses('add_group', { ...TANKS, pos: { x: 0, y: Infinity } }, 'BAD_VALUE').field, 'pos.y');
  assert.deepEqual(refuses('add_group', { ...TANKS, side: 'bleu' }, 'BAD_VALUE').allowed, ['blue', 'red', 'neutrals']);
  assert.equal(
    refuses(
      'add_group',
      JSON.parse('{"__proto__": 1, "side": "red", "country": "USSR", "pos": {"x":0,"y":0}, "units": []}'),
      'UNKNOWN_FIELD',
    ).field,
    '__proto__',
  );
});

test('a gesture is one step, and each update starts from the state before it', async () => {
  const { store } = await smallStore();
  const before = groupById(store.state, 3),
    seen = [];
  store.subscribe(({ changed }) => seen.push(changed));
  const gesture = store.gesture('Drag');
  for (const metres of [100, 200, 300]) assert.ok(gesture.update('move_objects', { ...convoy, byBearingDeg: 0, byDistanceM: metres }).ok);
  assert.equal(groupById(store.state, 3).x, before.x + 300);
  assert.equal(store.canUndo, false);
  assert.equal(store.gesturing, true);
  gesture.commit();
  assert.equal(store.gesturing, false);
  assert.equal(store.undoLabel, 'Drag');
  assert.equal(seen.length, 4, 'the end of the gesture is told as well');
  assert.deepEqual(seen[3], [{ kind: 'group', id: 3 }]);
  store.undo();
  assert.equal(groupById(store.state, 3), before);
  assert.equal(store.canUndo, false);
});

test('a gesture that is refused on the way keeps its last good place, and one that is cancelled leaves no trace', async () => {
  const { store } = await smallStore();
  const start = store.state,
    gesture = store.gesture('Drag');
  gesture.update('move_objects', { ...convoy, byBearingDeg: 0, byDistanceM: 100 });
  const good = store.state;
  assert.equal(gesture.update('move_objects', convoy).error.code, 'NEED_ONE_TARGET');
  assert.equal(store.state, good);
  gesture.cancel();
  assert.equal(store.state, start);
  assert.equal(store.canUndo, false);
  assert.throws(() => gesture.update('move_objects', convoy), /over/);
});

test('any other change ends an open gesture and keeps it; a question does not', async () => {
  const { store, does } = await smallStore();
  store.gesture('Drag').update('move_objects', { ...convoy, byBearingDeg: 0, byDistanceM: 100 });
  does('describe_mission', {});
  assert.equal(store.gesturing, true);
  does('add_group', TANKS);
  store.undo();
  assert.equal(store.undoLabel, 'Drag');
});

test('another mission can take the place of this one, and give it back', async () => {
  const { store } = await smallStore(),
    { store: other } = await smallStore();
  const mine = store.state;
  store.replace(other.state, 'Open');
  assert.equal(store.state, other.state);
  store.undo();
  assert.equal(store.state, mine);
});

test('a batch is all or nothing, one step, and its operations can name what the earlier ones made', async () => {
  const { store, does, refuses } = await smallStore();
  const before = textsOf(store.state),
    count = groups(store.state).length;
  const operations = [
    { op: 'add_group', input: { ...TANKS, name: 'First' } },
    {
      op: 'move_objects',
      input: {
        refs: [
          { kind: 'group', id: '$0.groupId' },
          { kind: 'unit', id: 33 },
        ],
        byBearingDeg: 90,
        byDistanceM: 500,
      },
    },
    { op: 'delete_objects', input: { refs: [{ kind: 'unit', id: '$0.unitIds.2' }] } },
    { op: 'delete_objects', input: { refs: [{ kind: 'group', id: 6 }] } },
  ];
  const trial = does('apply_batch', { label: 'Try', operations, dryRun: true });
  assert.equal(store.canUndo, false);
  const { results, diff, changed } = does('apply_batch', { label: 'Do', operations });
  assert.deepEqual(trial.diff, diff);
  assert.deepEqual(diff, { added: [results[0].groupId], changed: [3], removed: [6] });
  assert.equal(changed.length, new Set(changed.map((r) => `${r.kind}${r.id}`)).size);
  assert.equal(groups(store.state).length, count);
  assert.deepEqual([groupById(store.state, results[0].groupId).units.length, groupById(store.state, results[0].groupId).y], [2, 500]);
  undoesAll(store, before);

  const failed = refuses(
    'apply_batch',
    { label: 'Fail', operations: [...operations, { op: 'move_objects', input: convoy }] },
    'OPERATION_FAILED',
  );
  assert.deepEqual([failed.index, failed.op, failed.code], [4, 'move_objects', 'NEED_ONE_TARGET']);
  refuses('apply_batch', { label: 'Nested', operations: [{ op: 'apply_batch', input: { label: 'x', operations: [] } }] }, 'NESTED_BATCH');
  assert.equal(
    refuses(
      'apply_batch',
      { label: 'Later', operations: [{ op: 'delete_objects', input: { refs: [{ kind: 'group', id: '$3.groupId' }] } }] },
      'OPERATION_FAILED',
    ).code,
    'BAD_VALUE',
  );
});

test('every operation says what it is, in plain JSON', () => {
  for (const op of listOperations()) {
    assert.deepEqual(JSON.parse(JSON.stringify(op)), op);
    assert.match(op.name, /^[a-z]+(_[a-z]+)+$/);
    assert.equal(op.input.additionalProperties, false);
    assert.ok(op.summary && ['read', 'write', 'file'].includes(op.kind));
    for (const { code, when } of op.refuses) assert.ok(/^[A-Z_]+$/.test(code) && when, op.name);
  }
});

test('an operation leaves the state it was given as it was', async () => {
  const { store } = await smallStore();
  const { state } = store,
    before = textsOf(state);
  runOperation({ state, terrain: null, tables }, 'delete_objects', { refs: [{ kind: 'group', id: 6 }] });
  assert.deepEqual(textsOf(state), before);
  assert.deepEqual(state.meta.groups, {});
});
