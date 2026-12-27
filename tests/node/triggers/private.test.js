/**
 * The same rules on real missions, which stay on the machine that has them: MG_PRIVATE_MISSIONS names their folder. A failure says the
 * number of the mission and of the trigger, never a name.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { get, isTable, keys } from '../../../src/core/lua.js';
import { openMiz } from '../../../src/core/miz.js';
import { createStore } from '../../../src/core/store.js';
import { groups } from '../../../src/core/views.js';
import { compileRule } from '../../../src/core/triggers/compile.js';
import { describeTrigger } from '../../../src/core/triggers/describe.js';
import { rulesOf } from '../../../src/core/triggers/lists.js';
import { changedLines, tables, textsOf } from '../core/helpers.js';
import { reopened } from './helpers.js';

const FOLDER = process.env.MG_PRIVATE_MISSIONS;
const skip = !FOLDER && 'MG_PRIVATE_MISSIONS is not set';
const files = skip ? [] : fs.readdirSync(FOLDER).filter((name) => name.endsWith('.miz'));
const open = (name) => openMiz(fs.readFileSync(`${FOLDER}/${name}`));

/** Every text and mark of a table, by its path. */
function leaves(table, path = []) {
  return keys(table).flatMap((key) => {
    const value = get(table, key);
    return isTable(value) ? leaves(value, [...path, key]) : [[[...path, key].join(' '), value]];
  });
}

test('what DCS compiled is what we compile, to the letter', { skip }, async () => {
  for (const [i, name] of files.entries()) {
    const state = await open(name),
      written = new Map(leaves(get(state.docs.mission.root, 'trig')));
    const ours = new Map(
      rulesOf(state).flatMap((rule, j) => compileRule(tables.triggerCatalog, rule, j + 1).map(([p, v]) => [p.join(' '), v])),
    );
    assert.deepEqual([...ours.keys()].sort(), [...written.keys()].sort(), `mission ${i}`);
    for (const [path, text] of written) assert.ok(ours.get(path) === text, `mission ${i}: ${path}`);
  }
});

test('every trigger can be told', { skip }, async () => {
  for (const [i, name] of files.entries()) {
    const state = await open(name);
    rulesOf(state).forEach((rule, j) => {
      const { conditions, actions } = describeTrigger(state, j + 1);
      assert.ok(actions.length && [...conditions, ...actions].every(({ known }) => known), `mission ${i}, trigger ${j + 1}`);
    });
  }
});

test('the triggers of the file stay as they are when a sentence comes, is found again, and goes', { skip }, async () => {
  for (const [i, name] of files.entries()) {
    const store = createStore(await open(name), { tables }),
      before = textsOf(store.state),
      [first, second] = groups(store.state).filter(({ category }) => category === 'vehicle');
    const values = { groupId: first.id, spawnId: second.id };
    assert.ok(store.run('add_trigger', { recipe: 'reactToLosses', values }).ok, `mission ${i}`);
    const { gone } = changedLines(before.mission, textsOf(store.state).mission);
    assert.ok(
      gone.every((line) => line.startsWith('["lateActivation"]')),
      `mission ${i}`,
    );
    const again = await reopened(store.state),
      [sentence] = again.run('list_triggers', {}).sentences;
    assert.ok(again.run('delete_trigger', { sentenceId: sentence.id }).ok, `mission ${i}`);
    const { gone: lost, come } = changedLines(before.mission, textsOf(again.state).mission);
    assert.ok(
      [...lost, ...come].every((line) => line.startsWith('["lateActivation"]')),
      `mission ${i}`,
    );
  }
});
