/** Several groups in hand: how they are gathered, and which of them can go. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { blankMission } from '../../../src/core/blank.js';
import { createStore } from '../../../src/core/store.js';
import { loadTables } from '../../../src/core/tables.js';
import { useLanguage } from '../../../src/ui/i18n.js';
import { createSession } from '../../../src/ui/session.js';
import { add, chooseSeveral, isSeveral, middleOf, movable, toggle, withSites } from '../../../src/ui/several.js';

const tables = loadTables(), at = (x, y) => ({ x, y });
useLanguage('fr', JSON.parse(readFileSync(new URL('../../../src/i18n/fr.json', import.meta.url), 'utf8')));

function start() {
  const session = createSession({ store: createStore(blankMission(tables), { tables }), sayRefusal: assert.fail }), { store } = session;
  const does = (op, input) => {
    const result = store.run(op, input, 'op');
    assert.ok(result.ok, JSON.stringify(result.error));
    return result;
  };
  const tanks = y => does('add_group', { side: 'red', country: 'USSR', pos: at(0, y), units: [{ type: 'T-55', count: 2 }] }).groupId;
  const site = does('place_template', { templateId: 'east-sa8', level: 'normal', side: 'red', country: 'USSR', threatPoints: 3, groups: [
    { category: 'vehicle', units: [{ type: 'Osa 9A33 ln', pos: at(5000, 0) }] },
    { category: 'vehicle', units: [{ type: 'Ural-375', pos: at(4910, 0) }] },
  ] }).groupIds;
  return { session, store, does, a: tanks(0), b: tanks(1000), site };
}

test('a group in hand and several in hand never go together: each empties the other', () => {
  const { session, a, b } = start(), { selection, many, tool } = session;
  many.set([a, b, a]);
  assert.deepEqual(many.get(), [a, b]);
  selection.set({ kind: 'group', id: a });
  assert.deepEqual([many.get(), selection.get().id], [[], a]);
  many.set([b]);
  assert.equal(selection.get(), null);
  tool.set('choose', { several: true });
  selection.set({ kind: 'group', id: a });
  assert.equal(tool.get().options.several, false, 'one group is chosen: each touch no longer adds');
});

test('what goes away is no longer in hand, and nobody hears of a choice that stays the same', () => {
  const { session, does, a, b } = start(), heard = [];
  session.many.set([a, b]);
  session.many.subscribe(ids => heard.push(ids));
  session.many.set([a, b]);
  does('move_objects', { refs: [{ kind: 'group', id: a }], to: at(10, 0) });
  does('delete_objects', { refs: [{ kind: 'group', id: a }] });
  assert.deepEqual(heard, [[b]]);
});

test('a touch takes a whole site, and a second one lets it go', () => {
  const { session, store, a, site } = start(), { many } = session;
  assert.deepEqual(withSites(store.state, [site[1]]), site);
  toggle(session, [site[1]]);
  toggle(session, [a]);
  assert.deepEqual(many.get(), [...site, a]);
  toggle(session, [site[0]]);
  assert.deepEqual(many.get(), [a]);
  add(session, [a, site[0]]);
  assert.deepEqual(many.get(), [a, ...site]);
});

test('to choose several starts with what is in hand, and ends with nothing', () => {
  const { session, store, a } = start();
  const [, unit] = store.run('get_object', { ref: { kind: 'group', id: a }, parts: ['units'] }).object.units;
  session.selection.set({ kind: 'unit', id: unit.id });
  chooseSeveral(session, true);
  assert.deepEqual([session.many.get(), isSeveral(session)], [[a], true]);
  toggle(session, [a]);
  assert.deepEqual([session.many.get(), isSeveral(session)], [[], true], 'still choosing');
  chooseSeveral(session, false);
  assert.equal(isSeveral(session), false);
});

test('a locked group stays, and its whole site with it; the others turn around their own middle', () => {
  const { session, does, a, b, site } = start();
  does('lock_groups', { groupIds: [site[1]], locked: true });
  session.many.set([a, b, ...site]);
  const { groups, stays } = movable(session);
  assert.deepEqual([groups.map(({ id }) => id), stays], [[a, b], { locked: 2, parked: 0, tied: 0 }]);
  assert.deepEqual(middleOf(groups), at(0, 500));
});
