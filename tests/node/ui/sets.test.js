import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { blankMission } from '../../../src/core/blank.js';
import { createStore } from '../../../src/core/store.js';
import { loadTables } from '../../../src/core/tables.js';
import { useLanguage } from '../../../src/ui/i18n.js';
import { createSession } from '../../../src/ui/session.js';
import { isTogether, piecesText, refsTogether, setOf, setTitle, setsOf } from '../../../src/ui/sets.js';

const tables = loadTables(), at = (x, y) => ({ x, y });
useLanguage('fr', JSON.parse(readFileSync(new URL('../../../src/i18n/fr.json', import.meta.url), 'utf8')));

const battery = x => ({ templateId: 'east-sa8', level: 'normal', side: 'red', country: 'USSR', threatPoints: 3, groups: [
  { category: 'vehicle', units: [{ type: 'Osa 9A33 ln', pos: at(x, 0) }] },
  { category: 'vehicle', units: [{ type: 'Ural-375', pos: at(x - 90, 0) }] },
  { category: 'static', units: [{ type: 'FARP Tent', pos: at(x - 50, 0) }] },
] });

function start() {
  const session = createSession({ store: createStore(blankMission(tables), { tables }), sayRefusal: assert.fail }), { store } = session;
  const run = (op, input) => {
    const result = store.run(op, input, 'op.add');
    assert.ok(result.ok, JSON.stringify(result.error));
    return result;
  };
  return { session, store, run, ids: run('place_template', battery(0)).groupIds };
}

test('what a template places is one set, named after it, that counts its pieces', () => {
  const { store, run, ids } = start();
  const { groupId } = run('add_group', { side: 'red', country: 'USSR', pos: at(0, 2000), units: [{ type: 'T-55', count: 2 }] });
  const set = setOf(store.state, ids[2]);
  assert.deepEqual([set.main.id, set.members.map(({ id }) => id)], [ids[0], ids]);
  assert.match(setTitle(set), /SA-8/);
  assert.equal(piecesText(set.members), '1 lanceur, 1 camion, 1 bâtiment');
  assert.deepEqual(setOf(store.state, groupId).members.map(({ id }) => id), [groupId]);
  assert.equal(new Set(setsOf(store.state).values()).size, 2);
});

test('two batteries of the same template are two sets', () => {
  const { store, run, ids } = start(), other = run('place_template', battery(20000)).groupIds;
  assert.notEqual(setOf(store.state, ids[1]), setOf(store.state, other[1]));
});

test('the whole set follows a group, until one of its groups is in hand by itself', () => {
  const { session, run, ids } = start(), other = run('place_template', battery(20000)).groupIds;
  const moved = id => refsTogether(session, { kind: 'group', id }).map(ref => ref.id);
  assert.deepEqual(moved(ids[1]), [ids[1], ids[0], ids[2]]);
  session.selection.set({ kind: 'group', id: ids[0], alone: true });
  assert.deepEqual([moved(ids[1]), moved(other[0])], [[ids[1]], other]);
  assert.equal(isTogether(session, ids[0]), false);
  session.selection.set({ kind: 'group', id: ids[1] });
  assert.deepEqual(moved(ids[1]), [ids[1], ids[0], ids[2]], 'and again as soon as the set is chosen');
});

test('without its main group, the rest stays together, apart from the group that takes its id', () => {
  const { store, run, ids } = start();
  run('delete_objects', { refs: ids.map(id => ({ kind: 'group', id })).slice(0, 1) });
  const rest = setOf(store.state, ids[1]);
  assert.deepEqual(rest.members.map(({ id }) => id), ids.slice(1));
  const { groupId } = run('add_group', { side: 'red', country: 'USSR', pos: at(0, 2000), units: [{ type: 'T-55', count: 1 }] });
  assert.ok(!setOf(store.state, ids[1]).members.some(({ id }) => id === groupId));
});
