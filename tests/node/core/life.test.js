import test from 'node:test';
import assert from 'node:assert/strict';
import { isLife, lifeName, lifeOf, lifeSite, sortLife } from '../../../src/core/life.js';
import { groupById, groups } from '../../../src/core/views.js';
import { smallStore, textsOf } from './helpers.js';

const ASKED = { level: 'normal', kinds: ['stands'], where: 'players', seed: 'A' };
const COUNT = { statics: 2, flights: 0, bases: 1, ships: 0 };
const piece = (n, x, more = {}) => ({ op: 'add_static', input: { side: 'blue', country: 'USA', type: 'FARP Tent', pos: { x, y: 62000 },
  name: lifeName(lifeSite(1), n), hidden: true, meta: { source: 'life', role: 'stands', site: 'AMB-01', ...more } } });
const LIVELY = { asked: ASKED, count: COUNT, operations: [piece(1, -10000), piece(2, -10020, { set: '$0.groupId' }), piece(3, -10040)] };
const living = ({ state }) => groups(state).filter(isLife).map(({ name }) => name);

test('life is put, asked again and taken away, and the mission is then as it was, to the byte', async () => {
  const { store, does } = await smallStore(), before = textsOf(store.state);
  does('set_life', LIVELY);
  assert.deepEqual(living(store), ['AMB-01-01', 'AMB-01-02', 'AMB-01-03']);
  assert.deepEqual(lifeOf(store.state), { asked: ASKED, count: COUNT });
  does('set_life', LIVELY);
  assert.equal(living(store).length, 3);
  const { removed } = does('set_life', { asked: null });
  assert.equal(removed, 3);
  assert.deepEqual(textsOf(store.state), before);
  assert.equal(lifeOf(store.state), null);
  assert.ok(!('life' in store.state.meta));
});

test('what somebody took in hand stays with its scene, until everything is asked away', async () => {
  const { store, does } = await smallStore();
  does('set_life', LIVELY);
  const [first] = groups(store.state).filter(isLife);
  does('set_group', { groupId: first.id, name: 'Tent of the mess' });
  does('set_life', { asked: ASKED });
  assert.deepEqual(living(store), ['Tent of the mess', 'AMB-01-02']);
  does('set_life', { asked: null, evenIfTouched: true });
  assert.deepEqual(living(store), []);
});

test('what is locked stays, and holds its scene, not the whole base', async () => {
  const { store, does } = await smallStore();
  does('set_life', LIVELY);
  const [first] = groups(store.state).filter(isLife);
  does('lock_groups', { groupIds: [first.id], locked: true });
  const { kept } = does('set_life', { asked: null, evenIfTouched: true });
  assert.deepEqual(living(store), ['AMB-01-01', 'AMB-01-02']);
  assert.equal(kept.length, 2);
});

test('what the objective or a trigger names stays', async () => {
  const { store, does } = await smallStore();
  does('set_life', LIVELY);
  const last = groups(store.state).filter(isLife).at(-1);
  does('set_objective', { groupId: last.id });
  assert.deepEqual(sortLife(store.state).held.map(({ name }) => name), ['AMB-01-03']);
  does('set_life', { asked: null, evenIfTouched: true });
  assert.ok(groupById(store.state, last.id));
});

test('without our notes, as after the DCS editor, the name is enough', async () => {
  const { store, does } = await smallStore();
  does('set_life', { ...LIVELY, operations: LIVELY.operations.map(({ op, input: { meta, ...input } }) => ({ op, input })) });
  const bare = { ...store.state, meta: { ...store.state.meta, groups: {}, life: undefined } };
  assert.equal(groups(bare).filter(isLife).length, 3);
  store.replace(bare, 'Again');
  does('set_life', { asked: null });
  assert.deepEqual(living(store), []);
});

test('a static that is hidden is on no map of the game', async () => {
  const { store, does } = await smallStore();
  does('set_life', LIVELY);
  const { mission } = textsOf(store.state);
  for (const key of ['hidden', 'hiddenOnMFD', 'hiddenOnPlanner']) {
    assert.equal(mission.split(`["${key}"] = true`).length - 1, 3, key);
  }
});

test('in a batch, the pieces of a life count from their own first; one that is refused stops all of them', async () => {
  const { store, does, refuses } = await smallStore(), tent = { ...piece(1, -12000).input, name: 'Mess', meta: {} };
  const both = [{ op: 'add_static', input: tent }, { op: 'set_life', input: LIVELY }];
  const { results } = does('apply_batch', { label: 'Both', operations: both });
  const [first, second] = groups(store.state).filter(isLife).sort((a, b) => a.id - b.id);
  assert.ok(first.id !== results[0].groupId && second.meta.set === first.id);
  const { index, code } = refuses('set_life', { ...LIVELY, operations: [piece(1, -10000), piece(1, -10010)] }, 'OPERATION_FAILED');
  assert.deepEqual([index, code], [1, 'NAME_TAKEN']);
});
