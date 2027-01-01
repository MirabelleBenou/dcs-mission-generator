/**
 * Nothing that changes goes by in silence. Every value of several missions is changed in turn, whatever it is, and the card has to say so
 * under the name of what it belongs to; then every operation that the assistant may ask for, and several of them together.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get, isTable, keys, removeIn, setIn } from '../../../../src/core/lua.js';
import { translated } from '../../../../src/core/dictionary.js';
import { runOperation } from '../../../../src/core/ops/registry.js';
import { withRoot } from '../../../../src/core/state.js';
import { groupById, groups, zones } from '../../../../src/core/views.js';
import { createRandom } from '../../../../src/engine/random.js';
import { proposalOf } from '../../../../src/ui/assistant/changes.js';
import { differences } from '../../../../src/ui/assistant/differences.js';
import { draftOn, withBatch } from '../../../../src/ui/assistant/draft.js';
import { hisOperations } from '../../../../src/ui/assistant/put.js';
import { groupTitle } from '../../../../src/ui/titles.js';
import { BEFORE, WORKS } from '../../core/cases.js';
import { handMadeTerrain, smallMission } from '../../core/helpers.js';
import { blankDraft, env, run, tables } from './kit.js';

const cardOf = (base, state) => {
  const { changes, fromFile } = proposalOf({ ...draftOn(base), state }, env);
  return [...changes, ...fromFile].join('\n');
};

/** Every value of a document: the way to it, by keys. */
function* leaves(table, path = []) {
  for (const key of keys(table)) {
    const value = get(table, key);
    if (isTable(value)) yield* leaves(value, [...path, key]);
    else yield [[...path, key], value];
  }
}
const another = (value) => (typeof value === 'number' ? value + 41 : typeof value === 'boolean' ? !value
  : String(value).startsWith('DictKey_') ? 'Something else' : `${value} otherwise`);
/** One value of each sort is enough: the tenth vehicle is read as the first. */
const sortOf = (path) => path.map((key) => (typeof key === 'number' ? '#' : key)).join('.').replace(/^coalition\.\w+/, 'coalition.S');

/** The group or the zone that a value belongs to, by the way to it, read here and nowhere else. */
function ownerOf(state, path) {
  if (path[0] === 'coalition' && path[5] === 'group')
    return groupTitle(groupById(state, get(state.docs.mission.root, ...path.slice(0, 7), 'groupId')));
  return path[0] === 'triggers' && path[1] === 'zones' ? zones(state)[path[2] - 1].name : null;
}
const isNumbered = (path) => ['groupId', 'unitId', 'zoneId'].includes(path.at(-1));
/** What the DCS editor counts for itself, and what it last showed. */
const COUNTED = ['currentKey', 'maxDictId'];

test('any value of a mission that changes, comes or goes is on the card, with the name of what it belongs to', async () => {
  const drawn = run(blankDraft(), 'draw_mission', { genre: 'strike', awacs: true, tanker: true, fighters: true,
    flights: [{ aircraft: 'helicopter', count: 2 }, { aircraft: 'plane', role: 'cap', serves: 0 }] }).draft.state;
  const silent = [], seen = new Set();
  for (const base of [await smallMission(), drawn]) for (const doc of ['mission', 'warehouses', 'options']) {
    for (const [path, value] of leaves(base.docs[doc].root)) {
      const sort = `${doc}.${sortOf(path)}`;
      if (seen.has(sort) || COUNTED.includes(path[0]) || isNumbered(path)) continue;
      seen.add(sort);
      const owner = doc === 'mission' ? ownerOf(base, path) : null, { root } = base.docs[doc];
      for (const [how, next] of [['changed', setIn(root, path, another(value))], ['gone', removeIn(root, path)],
        ['new', setIn(root, [...path.slice(0, -1), 'somethingNew'], 7)]]) {
        // an empty text and no text are one
        if (how === 'gone' && translated(base, value) === '' && value !== '') continue;
        const text = cardOf(base, withRoot(base, doc, next));
        if (!text || (owner && path.at(-1) !== 'name' && !text.includes(owner))) silent.push(`${how} ${sort}: ${text || 'nothing'}`);
      }
    }
  }
  assert.ok(seen.size > 300, `${seen.size} sorts of values`);
  assert.deepEqual(silent, []);
});

test('whatever the assistant may ask for, each thing that it changed has its name on the card', async () => {
  const terrain = handMadeTerrain(), his = new Set(hisOperations().map(({ name }) => name)), ctx = { terrain, tables };
  const mission = await smallMission();
  for (const [op, input] of Object.entries(WORKS)) {
    if (!his.has(op)) continue;
    const before = (BEFORE[op] ?? []).reduce((state, [name, given]) => runOperation({ state, ...ctx }, name, given).state, mission);
    const done = withBatch(draftOn(before), ctx, [{ op, input }]);
    if (!done.ok) continue;
    named(before, done.draft.state, op);
  }
});

/** The groups that differ, found by their tables alone, have their title on the card. */
function named(before, after, what) {
  const text = cardOf(before, after);
  const tableOf = (state, id) => groups(state).find((group) => group.id === id);
  for (const { id } of [...groups(before), ...groups(after)]) {
    const [was, is] = [before, after].map((state) => tableOf(state, id));
    if (JSON.stringify({ ...was, meta: 0 }) === JSON.stringify({ ...is, meta: 0 })) continue;
    assert.ok(text.includes(groupTitle(was ?? is)), `${what}: ${groupTitle(was ?? is)} is not in\n${text}`);
  }
  if (differences(before, after).length) assert.ok(text, `${what}: nothing is said`);
}

test('twenty changes at once are all said', async () => {
  const mission = await smallMission(), ctx = { terrain: handMadeTerrain(), tables }, random = createRandom('silence', 1);
  const his = new Set(hisOperations().map(({ name }) => name)), all = Object.entries(WORKS).filter(([op]) => his.has(op) && !BEFORE[op]);
  for (let round = 0; round < 12; round++) {
    let draft = draftOn(mission);
    for (let i = 0; i < 20; i++) {
      const [op, input] = all[Math.floor(random() * all.length)], done = withBatch(draft, ctx, [{ op, input }]);
      if (done.ok) ({ draft } = done);
    }
    named(mission, draft.state, `round ${round}`);
  }
});
