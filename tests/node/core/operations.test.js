import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { listOperations } from '../../../src/core/ops/registry.js';
import { BEFORE, REFUSED, WORKS } from './cases.js';
import { handMadeTerrain, sameTexts, smallStore, textsOf, undoesAll } from './helpers.js';

const operations = listOperations();
/** What the schemas themselves refuse, for every operation. */
const BY_SCHEMA = ['BAD_VALUE', 'MISSING_FIELD', 'UNKNOWN_FIELD'];

for (const { name } of operations.filter((op) => op.kind !== 'read')) {
  test(`${name} works, reads back from the file, and is undone to the byte`, async () => {
    const { store, does } = await smallStore({ terrain: handMadeTerrain() });
    const original = textsOf(store.state);
    for (const [op, input] of BEFORE[name] ?? []) does(op, input);
    const before = store.state;
    assert.ok(WORKS[name], `no case for ${name}`);
    const { changed } = does(name, WORKS[name]);
    assert.notEqual(store.state, before);
    assert.ok(changed === null || changed.length > 0);
    const again = await openMiz(await saveMiz(store.state));
    sameTexts(textsOf(again), textsOf(store.state));
    assert.deepEqual(again.meta, JSON.parse(JSON.stringify(store.state.meta)));
    store.undo();
    assert.equal(store.state, before);
    undoesAll(store, original);
  });
}

// `asOpened`: what a file may hold and no operation writes
for (const [op, code, input, first = [], asOpened = null] of REFUSED) {
  test(`${op} refuses: ${code}`, async () => {
    const { store, does, refuses } = await smallStore({ terrain: code === 'NO_TERRAIN_DATA' ? null : handMadeTerrain() });
    for (const [name, before] of first) does(name, before);
    if (asOpened) store.replace(asOpened(store.state), 'opened');
    refuses(op, input, code);
  });
}

test('every refusal that an operation declares has a case, and every case is declared', () => {
  const key = (op, code) => `${op} ${code}`,
    cases = new Set(REFUSED.map(([op, code]) => key(op, code)));
  const declared = new Set(operations.flatMap(({ name, refuses }) => refuses.map(({ code }) => key(name, code))));
  assert.deepEqual(
    [...declared].filter((k) => !cases.has(k)),
    [],
  );
  assert.deepEqual(
    [...cases].filter((k) => !declared.has(k) && !BY_SCHEMA.includes(k.split(' ')[1])),
    [],
  );
});

test('an operation that changes nothing is no step of undo', async () => {
  const { store, does } = await smallStore();
  does('set_group', { groupId: 3, name: 'Convoy' });
  does('set_objective', {});
  does('set_briefing', { title: 'Small' });
  does('set_waypoint', { groupId: 3, index: 1 });
  does('move_objects', { refs: [{ kind: 'group', id: 4 }], byBearingDeg: 10, byDistanceM: 0 });
  assert.equal(store.canUndo, false);
});
