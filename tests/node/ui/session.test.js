import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blankMission } from '../../../src/core/blank.js';
import { createStore } from '../../../src/core/store.js';
import { loadTables } from '../../../src/core/tables.js';
import { createSession } from '../../../src/ui/session.js';

const tables = loadTables();
const tank = (extra = {}) => ({ side: 'red', country: 'USSR', pos: { x: 0, y: 0 }, units: [{ type: 'T-55', count: 2 }], ...extra });

function start(sayRefusal) {
  const session = createSession({ store: createStore(blankMission(tables), { tables }), sayRefusal });
  return { session, heard: listen(session.selection) };
}

function listen(channel) {
  const heard = [];
  channel.subscribe(value => heard.push(value));
  return heard;
}

test('an operation goes through the store, and its refusal is said', () => {
  const said = [], { session } = start(error => said.push(error.code));
  assert.equal(session.run('add_group', tank(), 'op.add').ok, true);
  assert.equal(session.store.undoLabel, 'op.add');
  assert.equal(session.run('add_group', tank({ units: [{ type: 'nothing' }] }), 'op.add').ok, false);
  assert.deepEqual(said, ['UNKNOWN_TYPE']);
});

test('the selection says each change once, and empties itself when the thing goes away', () => {
  const { session, heard } = start();
  const { groupId, unitIds } = session.run('add_group', tank(), 'op.add');
  session.selection.set({ kind: 'group', id: groupId });
  session.selection.set({ kind: 'group', id: groupId, point: null });
  assert.deepEqual(heard, [{ kind: 'group', id: groupId, point: null, alone: false }]);
  session.selection.set({ kind: 'unit', id: unitIds[1] });
  session.store.undo();
  assert.equal(session.selection.get(), null);
  assert.equal(heard.length, 3);
});

test('a chosen waypoint is forgotten when the route no longer has it; the group stays chosen', () => {
  const { session } = start();
  const { groupId } = session.run('add_group', tank({ route: [{ pos: { x: 1000, y: 0 } }] }), 'op.add');
  session.selection.set({ kind: 'group', id: groupId, point: 1 });
  session.run('move_objects', { refs: [{ kind: 'group', id: groupId }], to: { x: 50, y: 0 } }, 'op.move');
  assert.equal(session.selection.get().point, 1);
  session.store.undo();
  session.store.undo();
  assert.equal(session.selection.get(), null);
});

test('each tool keeps its options', () => {
  const { session } = start(), heard = listen(session.tool);
  session.tool.set('unit', { type: 'T-55', count: 4 });
  session.tool.set('choose');
  session.tool.set('unit', { count: 2 });
  assert.deepEqual(heard.at(-1), { name: 'unit', options: { type: 'T-55', count: 2 } });
  assert.throws(() => session.tool.set('hammer'));
});

test('what the panels ask to see reaches the map', () => {
  const { session } = start(), seen = [];
  const stop = session.onShow(ref => seen.push(ref));
  session.show({ kind: 'group', id: 3 });
  stop();
  session.show({ kind: 'group', id: 4 });
  assert.deepEqual(seen, [{ kind: 'group', id: 3 }]);
});

test('the place that is offered goes away as soon as anything else changes', () => {
  const { session } = start(), heard = listen(session.offer), offer = { from: { x: 0, y: 0 }, to: { x: 500, y: 0 }, take: () => {} };
  const { groupId } = session.run('add_group', tank(), 'op.add');
  const changes = [() => session.tool.set('unit'), () => session.selection.set({ kind: 'group', id: groupId }),
    () => session.many.set([groupId]), () => session.store.undo(), () => session.offer.set(null)];
  for (const change of changes) {
    session.offer.set(offer);
    assert.equal(session.offer.get(), offer);
    change();
    assert.equal(session.offer.get(), null);
  }
  assert.equal(heard.length, 2 * changes.length);                         // each once
});
