import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../../src/core/checks.js';
import { get, isTable, keys, list, removeIn, sameValue, setIn } from '../../../src/core/lua.js';
import { nextIds, usedNames } from '../../../src/core/edit.js';
import { brokenCitations } from '../../../src/core/references.js';
import { withRoot } from '../../../src/core/state.js';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { countriesOfSides, groups } from '../../../src/core/views.js';
import { indexOf } from '../../../src/core/walk.js';
import { handMadeTerrain, smallStore, tables, textsOf, undoesAll } from './helpers.js';
import { randomOperation, stream } from './random.js';

const RUNS = 200,
  LENGTH = 12,
  HOLED = 150;

/** What is true of every mission that went through our operations. */
function requireSound(state) {
  const all = groups(state),
    units = all.flatMap((g) => g.units),
    sides = countriesOfSides(state),
    unique = (items) => assert.equal(new Set(items).size, items.length);
  unique(all.map((g) => g.id));
  unique(units.map((u) => u.id));
  unique(all.map((g) => g.name));
  unique(units.map((u) => u.name));
  for (const { path, table } of indexOf(state.docs.mission.root).all) {
    const siblings = keys(get(state.docs.mission.root, ...path.slice(0, -1)));
    assert.ok(
      siblings.every((key, i) => key === i + 1),
      'a list has no hole',
    );
    assert.ok(list(get(table, 'units')).length > 0, 'no group is empty');
  }
  for (const g of all) {
    assert.ok(sides[g.side].includes(g.countryId));
    assert.deepEqual([g.x, g.y], [g.units[0].x, g.units[0].y], 'a group is where its first unit is');
    for (const p of [...g.units, ...g.route]) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
    if (g.category === 'static' || !g.meta) continue;
    assert.equal(g.route[0].timeLocked, true);
    g.route.slice(1).forEach((p, i) => assert.ok(p.etaS >= g.route[i].etaS && p.speedKmh > 0, 'the hours go forward'));
  }
}

/** What is read of a mission by pieces, whole. */
function kept(state) {
  const { all, repeated } = indexOf(state.docs.mission.root),
    names = usedNames(state);
  return {
    next: nextIds(state),
    places: all.map(({ id, side, countryId, category, path }) => [id, side, countryId, category, ...path]),
    named: groups(state).every((g) => names.group.has(g.name) && g.units.every((u) => names.unit.has(u.name))),
    twice: all.filter(({ id }) => repeated.group.has(id)).length,
    broken: brokenCitations(state),
  };
}

test(`${RUNS} runs of random operations: what is read back is the state, and undoing all gives the first text`, async () => {
  const done = {},
    terrain = handMadeTerrain();
  for (let seed = 1; seed <= RUNS; seed++) {
    const random = stream(seed),
      { store } = await smallStore({ terrain: seed % 2 ? terrain : null }),
      before = textsOf(store.state);
    for (let i = 0; i < LENGTH; i++) {
      const [op, input] = randomOperation(store.state, random),
        { ok } = store.run(op, input);
      if (ok) done[op] = (done[op] ?? 0) + 1;
    }
    try {
      requireSound(store.state);
      check(store.state, { terrain, tables });
      const again = await openMiz(await saveMiz(store.state));
      for (const name of Object.keys(before)) assert.ok(sameValue(again.docs[name].root, store.state.docs[name].root), name);
      // what was kept from one operation to the next is what is read of a mission that was just opened
      assert.deepEqual(kept(store.state), kept(again));
      undoesAll(store, before);
    } catch (error) {
      error.message = `seed ${seed}: ${error.message}`;
      throw error;
    }
  }
  const never = Object.entries(done).filter(([, times]) => times < 5);
  assert.deepEqual(never, []);
  assert.ok(Object.keys(done).length >= 24, `only ${Object.keys(done)}`);
});

/** The mission with some of its values gone, or of another kind: as a file that another program wrote, or that somebody damaged. */
function withHoles(root, random) {
  let next = root;
  for (let i = 0; i < 6; i++) {
    const path = ['coalition'];
    for (let at = get(next, 'coalition'); isTable(at) && keys(at).length && (path.length < 5 || random() < 0.85); at = get(next, ...path)) {
      path.push(keys(at)[Math.floor(random() * keys(at).length)]);
    }
    const strange = [undefined, 'text', -1, true, {}][Math.floor(random() * 5)];
    next = strange === undefined ? removeIn(next, path) : setIn(next, path, strange);
  }
  return next;
}

test('on a mission with holes, an operation works or refuses, but never breaks', async () => {
  const terrain = handMadeTerrain();
  for (let seed = 1; seed <= HOLED; seed++) {
    const random = stream(seed),
      { store } = await smallStore({ terrain: seed % 2 ? terrain : null });
    store.replace(withRoot(store.state, 'mission', withHoles(store.state.docs.mission.root, random)), 'Holes');
    let last = '';
    try {
      for (let i = 0; i < 25; i++) {
        last = 'before the operations';
        const [op, input] = randomOperation(store.state, random);
        last = `${op} ${JSON.stringify(input)}`;
        store.run(op, input);
        last = `check after ${last}`;
        check(store.state, { terrain, tables });
      }
      last = 'questions';
      store.run('describe_mission', {});
      for (const { id } of groups(store.state)) store.run('get_object', { ref: { kind: 'group', id } });
      last = 'save';
      await saveMiz(store.state);
    } catch (error) {
      error.message = `seed ${seed}, ${last}: ${error.message}`;
      throw error;
    }
  }
});
