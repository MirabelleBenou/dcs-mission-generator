/** What is in hand: the whole first, a step closer at each touch, a step back from anywhere. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { blankMission } from '../../../src/core/blank.js';
import { createStore } from '../../../src/core/store.js';
import { loadTables } from '../../../src/core/tables.js';
import { groupById } from '../../../src/core/views.js';
import { heldBy, heldName, pointRef, stepBack, takenBy, touched } from '../../../src/ui/held.js';
import { useLanguage } from '../../../src/ui/i18n.js';
import { createSession } from '../../../src/ui/session.js';
import { refsOf } from '../../../src/ui/sets.js';

const tables = loadTables(), at = (x, y) => ({ x, y });
useLanguage('fr', JSON.parse(readFileSync(new URL('../../../src/i18n/fr.json', import.meta.url), 'utf8')));

function start() {
  const session = createSession({ store: createStore(blankMission(tables), { tables }), sayRefusal: assert.fail }), { store } = session;
  const tanks = store.run('add_group', { side: 'red', country: 'USSR', pos: at(0, 5000), units: [{ type: 'T-55', count: 3 }] }, 'op');
  const battery = { templateId: 'east-sa8', level: 'normal', side: 'red', country: 'USSR', threatPoints: 3 };
  const site = store.run('place_template', { ...battery, groups: [
    { category: 'vehicle', units: [{ type: 'Osa 9A33 ln', pos: at(0, 0) }] },
    { category: 'vehicle', units: [{ type: 'Ural-375', pos: at(-90, 0) }, { type: 'Ural-375', pos: at(-90, 30) }] },
  ] }, 'op');
  let last = null;
  /** A finger on a group, or on one of its units, from close. */
  const touch = (groupId, unitId = null, apart = true) => {
    const now = session.selection.get();
    session.selection.set(touched(session, { groupId, unitId, apart, again: now !== null && now === last }));
    last = session.selection.get();
    return heldBy(session);
  };
  return { session, store, touch, tanks, site: site.groupIds, unitsOf: id => groupById(store.state, id).units.map(unit => unit.id) };
}

const seen = ({ level, group, unitId }) => [level, group.id, unitId];

test('the first touch on a unit gives its group, the next one the unit under the finger, then any other of the group', () => {
  const { touch, tanks: { groupId, unitIds: [a, b, c] } } = start();
  assert.deepEqual(seen(touch(groupId, b)), ['group', groupId, null]);
  assert.deepEqual(seen(touch(groupId, c)), ['unit', groupId, c]);
  assert.deepEqual(seen(touch(groupId, a)), ['unit', groupId, a]);
  assert.deepEqual(seen(touch(groupId)), ['group', groupId, null], 'its symbol is the whole group');
});

test('what was put, or chosen in the panel, is touched whole first', () => {
  const { session, touch, tanks: { groupId, unitIds: [a] } } = start();
  session.selection.set({ kind: 'group', id: groupId });
  assert.deepEqual(seen(touch(groupId, a)), ['group', groupId, null]);
  assert.deepEqual(seen(touch(groupId, a)), ['unit', groupId, a]);
});

test('a site is touched whole, then one group of it, then a unit; from afar it stays whole', () => {
  const { touch, site: [main, support], unitsOf, store } = start(), [truck] = unitsOf(support);
  assert.deepEqual(seen(touch(support, truck)), ['site', main, null]);
  assert.deepEqual(seen(touch(main, null, false)), ['site', main, null]);
  const held = touch(support, truck);
  assert.deepEqual(seen(held), ['group', support, null]);
  assert.equal(heldName(store.state, held), groupById(store.state, support).name);
  assert.deepEqual(seen(touch(main, unitsOf(main)[0])), ['group', main, null], 'the other group of the site');
  touch(support, truck);
  assert.deepEqual(seen(touch(support, truck)), ['unit', support, truck]);
});

test('one step back at a time: the unit, the group, the site, nothing', () => {
  const { session, site: [main, support], unitsOf } = start(), levels = [];
  session.selection.set({ kind: 'unit', id: unitsOf(support)[1] });
  while (heldBy(session)) {
    levels.push(seen(heldBy(session)).slice(0, 2));
    session.selection.set(stepBack(session));
  }
  assert.deepEqual(levels, [['unit', support], ['group', support], ['site', main]]);
  session.selection.set({ kind: 'target', id: 1 });
  assert.equal(stepBack(session), null);
});

test('a hand takes the whole site along, or the group that is in hand by itself', () => {
  const { session, store, site: [main, support], unitsOf, tanks } = start();
  const along = id => refsOf(store.state, takenBy(session, id)).map(ref => ref.id);
  assert.deepEqual(along(support), [main, support]);
  session.selection.set({ kind: 'group', id: support, alone: true });
  assert.deepEqual([along(support), along(main), along(tanks.groupId)], [[support], [main], [tanks.groupId]]);
  session.selection.set({ kind: 'unit', id: unitsOf(support)[0] });
  assert.deepEqual(along(support), [support]);
});

test('a point of the route keeps in hand what was', () => {
  const { session, site: [main] } = start();
  session.selection.set({ kind: 'group', id: main });
  assert.deepEqual(pointRef(session, 1), { kind: 'group', id: main, point: 1, alone: false });
  session.selection.set({ kind: 'group', id: main, alone: true });
  assert.equal(pointRef(session, 1).alone, true);
});
