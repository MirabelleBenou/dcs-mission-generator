/** No script comes in, goes out or is copied by the assistant, by whatever way; and what it is given to read holds none. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get, serialize, setIn } from '../../../../src/core/lua.js';
import { listOperations, runOperation } from '../../../../src/core/ops/registry.js';
import { textOfScript } from '../../../../src/core/scripts.js';
import { withRoot } from '../../../../src/core/state.js';
import { indexOf } from '../../../../src/core/walk.js';
import { groupById, groups, tasksAt, triggers } from '../../../../src/core/views.js';
import { proposalOf } from '../../../../src/ui/assistant/changes.js';
import { draftOn, withBatch } from '../../../../src/ui/assistant/draft.js';
import { textToPaste } from '../../../../src/ui/assistant/prompt.js';
import { hisOperations } from '../../../../src/ui/assistant/put.js';
import { missionSummary } from '../../../../src/ui/assistant/summary.js';
import { BEFORE, WORKS } from '../../core/cases.js';
import { handMadeTerrain, smallMission } from '../../core/helpers.js';
import { TANKS, blankDraft, change, env, run, tables } from './kit.js';

const LUA = 'trigger.action.outText("NOT HIS", 10)', HIS = 'trigger.action.outText("THE FILE", 10)';
const ctx = { terrain: handMadeTerrain(), tables };
const written = ({ docs }) => Object.values(docs).filter(Boolean).map(serialize).join('\n');
const count = (state, text) => written(state).split(text).length - 1;
const tries = (draft, ...operations) => run(draft, 'change_mission', { operations: operations.map(([op, input]) => ({ op, input })) },
  { ...env, ...ctx });

/** The mission of the tests, with a script at the start of the group 4. */
async function withScript() {
  const state = await smallMission(), input = { groupId: 4, index: 0, task: 'runScript', params: { lua: HIS } };
  return runOperation({ state, ...ctx }, 'add_task', input).state;
}
const placeOf = (state) => tasksAt(state, 4, 0).findIndex(({ task }) => task === 'runScript');

test('the name of a task cannot become a script by what stands for an earlier result', async () => {
  const fresh = change(blankDraft(), [TANKS.op, TANKS.input]).draft, file = draftOn(await smallMission());
  for (const [draft, groupId] of [[fresh, 1], [file, 4]]) for (const n of [0, 1]) {
    const here = { groupId, index: 0 }, { draft: after } = tries(draft,
      ['add_task', { ...here, task: 'hold', name: 'runScript', until: { durationS: 1 } }],
      ['add_task', { ...here, task: `$0.tasks.${n}.name`, params: { lua: LUA } }], ['remove_task', { ...here, taskIndex: n }]);
    assert.equal(count(after.state, 'NOT HIS'), 0);
  }
});

test('a script of the file stays, once, where it is: it is not copied, nor lost in passing', async () => {
  const state = await withScript(), start = draftOn(state), at = placeOf(state), next = { groupId: 4, index: 0, taskIndex: at + 1 };
  const hold = { groupId: 4, index: 0, task: 'hold', until: { durationS: 1 } };
  const ways = {
    duplicate: [['duplicate_objects', { refs: [{ kind: 'group', id: 4 }], to: { x: 1000, y: 2000 } }]],
    shifted: [['add_task', { ...hold, position: 0 }], ['remove_task', next]],
    referred: [['add_task', { ...hold, position: at }], ['remove_task', next]],
    changed: [['change_task', { groupId: 4, index: 0, taskIndex: at, params: { lua: LUA } }]],
    copied: [['copy_settings', { fromGroupId: 4, toGroupIds: [3], sections: ['route'] }]],
  };
  for (const [way, operations] of Object.entries(ways)) {
    const { draft, answer } = tries(start, ...operations);
    assert.equal(count(draft.state, 'THE FILE'), 1, way);
    assert.equal(count(draft.state, 'NOT HIS'), 0, way);
    if (answer.refused) assert.equal(draft, start, way);
  }
  assert.match(tries(start, ...ways.duplicate).answer.says, /script/);
});

test('a script that the user took away does not come back with the group as it was', async () => {
  const state = await withScript(), index = { groupId: 4, index: 0, taskIndex: placeOf(state) };
  const without = runOperation({ state, ...ctx }, 'remove_task', index).state;
  assert.equal(count(tries(draftOn(without), ['restore_group', { groupId: 4 }]).draft.state, 'THE FILE'), 0);
});

test('a task that nobody here knows is not copied; it may go away, and the card names it', async () => {
  const state = await smallMission(), { path } = indexOf(state.docs.mission.root).groups.get(3);
  const tasks = [...path, 'route', 'points', 1, 'task', 'params', 'tasks'];
  const strange = { id: 'DanceInTheSky', number: 1, enabled: true, params: { a: 1 } };
  const start = draftOn(withRoot(state, 'mission', setIn(state.docs.mission.root, [...tasks, 1], strange)));
  const { answer } = tries(start, ['duplicate_objects', { refs: [{ kind: 'group', id: 3 }], to: { x: 1000, y: 2000 } }]);
  assert.deepEqual([answer.refused, answer.params.why], ['NOT_FOR_ASSISTANT', 'unknown']);
  const gone = tries(start, ['remove_task', { groupId: 3, index: 0, taskIndex: 0 }]);
  assert.equal(gone.isError, false, JSON.stringify(gone.answer));
  assert.match(proposalOf(gone.draft, env).changes.join(), /Retirer une tâche.*DanceInTheSky/);
});

test('a group that goes away whole takes its script, and the card says it', async () => {
  const refs = [{ kind: 'group', id: 4 }], gone = tries(draftOn(await withScript()), ['delete_objects', { refs, evenIfReferenced: true }]);
  assert.equal(count(gone.draft.state, 'THE FILE'), 0);
  assert.match(proposalOf(gone.draft, env).fromFile.join(), /avec son script/);
});

test('the triggers that load or hold a script are not his', async () => {
  const state = await smallMission(), draft = draftOn(state);
  for (const recipe of ['loadScripts', 'nope']) assert.ok(tries(draft, ['add_trigger', { recipe, values: { files: [] } }]).isError, recipe);
  const text = { recipe: 'messageAtStart', values: { text: `"); ${LUA} --`, side: 'blue' } };
  const { draft: said, isError } = tries(draft, ['add_trigger', text]);
  assert.deepEqual([isError, count(said.state, 'a_do_script')], [false, count(state, 'a_do_script')]);
});

test('every operation that is his still goes through, when no script is in its way', async () => {
  const his = new Set(hisOperations().map(({ name }) => name));
  const mission = await smallMission(), refused = [];
  for (const [op, input] of Object.entries(WORKS)) {
    if (!his.has(op)) continue;
    const before = (BEFORE[op] ?? []).reduce((state, [name, given]) => runOperation({ state, ...ctx }, name, given).state, mission);
    const done = withBatch(draftOn(before), ctx, [{ op, input }], { holdsLocked: false });
    if (!done.ok) refused.push(`${op}: ${done.error.code} ${done.error.params?.why ?? ''}`);
  }
  assert.deepEqual(refused, []);
});

test('what he reads says that there is a script, and not what is in it', async () => {
  const state = await withScript(), draft = draftOn(state);
  const questions = [['list_triggers', {}], ...groups(state).map(({ id }) => ['get_object', { ref: { kind: 'group', id } }])];
  const answers = questions.map(([question, input]) => JSON.stringify(run(draft, 'read_mission', { question, input }).answer)).join('\n');
  assert.ok(!/THE FILE|getByName/.test(answers));
  assert.match(answers, /a script of \d+ characters/);
  assert.ok(groupById(state, 4));
});

test('what he reads of a trigger of the file says that it runs a script, and not what the script says', async () => {
  const state = await smallMission(), path = ['trigrules', 2], rule = triggers(state)[1];
  assert.deepEqual(rule.actions, ['a_do_script']);
  const lua = { predicate: 'c_lua_predicate', text: LUA, KeyDict_text: LUA }, said = { predicate: 'a_out_text_delay', text: 'Bonjour.' };
  const root = setIn(setIn(state.docs.mission.root, [...path, 'rules', 2], lua), [...path, 'actions', 2], said);
  const draft = draftOn(withRoot(state, 'mission', root));
  const refs = [{ id: 1 }, { id: 2 }, { name: rule.name }].map((ref) => ({ kind: 'trigger', ...ref }));
  const asked = [['list_objects', { kind: 'trigger' }], ['list_triggers', {}], ['describe_mission', {}],
    ...refs.map((ref) => ['get_object', { ref }])];
  const read = asked.map(([question, input]) => JSON.stringify(run(draft, 'read_mission', { question, input }).answer)).join('\n');
  assert.match(read, /a_do_script","text":"a script of \d+ characters, that is not shown"/);
  assert.match(read, /"text":"Bonjour\."/, 'a message is no script');
  assert.doesNotMatch(read, /NOT HIS|getByName/);
});

test('a script of the file that reads the same text as the briefing is not written again through the briefing', async () => {
  const state = await smallMission(), root = state.docs.mission.root, key = get(root, 'descriptionText');
  assert.match(key, /^DictKey_/);
  const draft = draftOn(withRoot(state, 'mission', setIn(root, ['trigrules', 2, 'actions', 1, 'text'], key)));
  const writes = ['set_briefing', { situation: 'NOT_HIS()' }], { draft: after, answer } = tries(draft, writes);
  assert.deepEqual([after === draft, answer.refused, answer.params.why], [true, 'NOT_FOR_ASSISTANT', 'ofMission']);
  assert.match(answer.says, /scripts of the mission/);
  assert.equal(tries(draftOn(state), writes).isError, false, 'a briefing of its own is written as one wants');
});

/**
 * A mission with a word of its own in every place where DCS runs a text: `{ state, marks }`. The places that the page writes itself are
 * filled by the page.
 */
async function markedEverywhere() {
  const marks = [], mark = (name) => { marks.push(name); return `return ${name}()`; };
  const controlled = (id, params) => ({ id: 'ControlledTask', number: 1, enabled: true, auto: false,
    params: { task: { id, params: {} }, ...params } });
  const written = { Orbit: { condition: { condition: mark('IF_MARK') }, stopCondition: { condition: mark('UNTIL_MARK'), duration: 60 } } };
  let state = await smallMission();
  const put = (path, value) => { state = withRoot(state, 'mission', setIn(state.docs.mission.root, path, value)); };
  const op = (name, input) => { state = runOperation({ state, ...ctx }, name, input).state; };
  op('add_task', { groupId: 4, index: 0, task: 'runScript', params: { lua: mark('TASK_MARK') } });
  op('add_file', { name: 'mine.lua', text: mark('FILE_MARK') });
  for (const [id, params] of Object.entries(written)) for (const groupId of [3, 11]) {
    const { path } = indexOf(state.docs.mission.root).groups.get(groupId);
    put([...path, 'route', 'points', 1, 'task', 'params', 'tasks', 1], controlled(id, params));
    put([...path, 'route', 'points', 1, 'task', 'params', 'tasks', 2], { id: 'DanceInTheSky', number: 2, enabled: true,
      params: { code: mark('STRANGE_MARK') } });
  }
  put(['trigrules', 2, 'rules', 2], { predicate: 'c_lua_predicate', text: mark('RULE_MARK'), KeyDict_text: mark('KEY_MARK') });
  put(['trigrules', 2, 'actions', 1, 'text'], mark('ACTION_MARK'));
  put(['trig', 'actions', 1], mark('COMPILED_MARK'));
  put(['trig', 'custom', 1], mark('CUSTOM_MARK'));
  put(['trig', 'customStartup', 1], mark('STARTUP_MARK'));
  put(['goals', 1], { comment: 'A goal', score: 100, side: 'OFFLINE', predicate: 'score', rules: { 1: { predicate: 'c_lua_predicate',
    text: mark('GOAL_MARK') } } });
  put(['initScript'], mark('START_MARK'));
  // a file may have its briefing read the text of a script
  put(['descriptionText'], `Before. ${mark('SHARED_MARK')} After.`);
  put(['trigrules', 1, 'actions', 2], { predicate: 'a_do_script', text: 'return SHARED_MARK()' });
  return { state, marks: [...new Set(marks)] };
}

test('no word of any script goes out, wherever DCS may run one, whatever is asked or changed', async () => {
  const { state, marks } = await markedEverywhere(), draft = draftOn(state), out = [], its = { ...env, ...ctx };
  const held = [written(state), ...state.files.map((file) => textOfScript(file) ?? '')].join('\n');
  for (const mark of marks) assert.ok(held.includes(mark), `${mark} is in the mission`);
  const ask = (name, input) => {
    const { answer } = run(draft, name, input, its);
    out.push(JSON.stringify([name, input, answer]));
    return answer;
  };
  const read = (question, input) => ask('read_mission', { question, input });
  const questions = listOperations().filter(({ kind }) => kind === 'read');
  for (const { name, input } of questions) {
    read(name, {});
    for (const [field, schema] of Object.entries(input.properties)) for (const value of schema.enum ?? []) read(name, { [field]: value });
  }
  for (const kind of ['group', 'unit', 'zone', 'target', 'trigger', 'drawing', 'file'])
    for (const { id, name } of read('list_objects', { kind }).items ?? []) for (const ref of [{ kind, id }, { kind, name }]) {
      for (const question of ['get_object', 'find_references']) read(question, { ref });
    }
  for (const { id } of groups(state)) for (const [op, input] of [['set_group', { groupId: id, lateActivation: true }],
    ['remove_task', { groupId: id, index: 0, taskIndex: 0 }], ['change_task', { groupId: id, index: 0, taskIndex: 0, params: {} }],
    ['duplicate_objects', { refs: [{ kind: 'group', id }], to: { x: 1000, y: 2000 } }],
    ['delete_objects', { refs: [{ kind: 'group', id }], evenIfReferenced: true }]]) ask('change_mission', { operations: [{ op, input }] });
  const summary = missionSummary({ state, ...its });
  out.push(JSON.stringify(summary), textToPaste('x', summary, its, {}));
  assert.ok(out.length > 100 && out.join().includes('that is not shown'));
  for (const mark of marks) assert.equal(out.find((text) => text.includes(mark))?.slice(0, 300), undefined, mark);
});
