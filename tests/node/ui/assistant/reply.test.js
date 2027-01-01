import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groups } from '../../../../src/core/views.js';
import { textToPaste } from '../../../../src/ui/assistant/prompt.js';
import { readReply, runReply } from '../../../../src/ui/assistant/reply.js';
import { missionSummary } from '../../../../src/ui/assistant/summary.js';
import { TANKS, blankDraft, env } from './kit.js';

const callsIn = (text) => readReply(text).calls.map(({ name }) => name);
const json = JSON.stringify;

test('an answer is read with any prose around it', () => {
  const block = json({ say: 'Voilà.', calls: [{ tool: 'draw_mission', input: { genre: 'strike' } }, { tool: 'change_mission',
    input: { operations: [TANKS] } }] }, null, 2);
  const fenced = `Bien sûr\u202f! Voici :\n\n\`\`\`json\n${block}\n\`\`\`\n\nDites-moi {si} cela va.`;
  for (const text of [block, fenced, `a [note] {then} ${block}`,
    block.replace(/"/g, (_, i) => (i % 2 ? '“' : '”'))]) {
    const { say, calls } = readReply(text);
    assert.deepEqual([say, calls.map(({ name }) => name)], ['Voilà.', ['draw_mission', 'change_mission']]);
    assert.deepEqual(calls[0].input, { genre: 'strike' });
  }
});

test('a list of operations, one of them, an order, or both are enough', () => {
  assert.deepEqual(callsIn(json([TANKS])), ['change_mission']);
  assert.deepEqual(callsIn(json({ operations: [TANKS] })), ['change_mission']);
  assert.deepEqual(callsIn(json(TANKS)), ['change_mission']);
  assert.deepEqual(callsIn(json({ genre: 'strike', difficulty: 'easy' })), ['draw_mission']);
  const both = `Une frappe : ${json({ order: { genre: 'strike' }, operations: [TANKS] })}`;
  assert.deepEqual(callsIn(both), ['draw_mission', 'change_mission']);
  assert.equal(readReply(`Je pose quatre chars. ${json([TANKS])}`).say, 'Je pose quatre chars.');
  assert.deepEqual(readReply(json({ say: 'Rien à faire.', calls: [] })), { say: 'Rien à faire.', calls: [] });
});

test('what holds nothing of this is refused', () => {
  for (const text of ['', 'Bonjour.', '{"a": 1}', '[1, 2]', '{"calls": [{"tool": "rm"}]}', '{ "operations": [', '}{'])
    assert.throws(() => readReply(text), ({ code }) => code === 'NOTHING_TO_READ', text);
});

test('nothing of an answer is lost in silence: all its blocks are read, and one that is cut is refused', () => {
  const draw = { tool: 'draw_mission', input: { genre: 'strike' } }, rain = { op: 'set_weather', input: { mode: 'simple', sky: 'rain' } };
  const two = `D’abord :\n${json({ say: 'Une frappe.', calls: [draw] })}\nPuis :\n${json({ say: 'Et la pluie.', operations: [rain] })}`;
  assert.deepEqual([readReply(two).say, callsIn(two)], ['Une frappe.\nEt la pluie.', ['draw_mission', 'change_mission']]);
  const same = json({ calls: [draw] });
  assert.deepEqual(callsIn(`${same}\n\n${same}`), ['draw_mission'], 'the same block twice is one');
  const whole = json({ say: 'Voilà.', calls: [draw, { tool: 'change_mission', input: { operations: [TANKS, rain] } }] }, null, 1);
  const cuts = [whole.slice(0, -4), whole.slice(0, whole.indexOf('"rain"')), whole.replace('"strike"', '"strike'),
    `${same}\n${whole.slice(0, -9)}`];
  const isRefused = ({ code }) => ['CUT_REPLY', 'NOTHING_TO_READ'].includes(code);
  for (const cut of cuts) assert.throws(() => readReply(cut), isRefused, cut.slice(-60));
  const some = [{ tool: 'rm', input: {} }, { tool: 'change_mission', input: { operations: [TANKS] } }];
  const unknown = runReply(readReply(json({ say: 'x', calls: some })), { draft: blankDraft(), env });
  assert.deepEqual([groups(unknown.draft.state).length, unknown.refused.map(({ error }) => error.code)], [1, ['UNKNOWN_TOOL']]);
  assert.match(unknown.back, /1\. rm: [^]*UNKNOWN_TOOL/);
});

test('the text that the page prepared is no answer, and one that goes down for ever neither', () => {
  const own = textToPaste('La pluie.', missionSummary({ state: blankDraft().state, ...env }), env);
  assert.throws(() => readReply(own), ({ code }) => code === 'OWN_TEXT');
  const deep = `{"calls":[{"tool":"find_place","input":${'{"a":'.repeat(5000)}1${'}'.repeat(5000)}}]}`;
  assert.throws(() => readReply(deep), ({ code }) => code === 'CUT_REPLY');
});

test('a long text that was pasted by mistake holds nobody up', () => {
  const start = Date.now();
  assert.throws(() => readReply('{ "a": ['.repeat(40000)), ({ code }) => code === 'NOTHING_TO_READ');
  assert.ok(Date.now() - start < 5000);
});

test('the same draft and the same refusals as by the service; what was asked or refused goes back in a text', () => {
  const run = (...calls) => runReply({ say: 'x', calls }, { draft: blankDraft(), env });
  const good = run({ name: 'change_mission', input: { operations: [TANKS] } });
  assert.deepEqual([groups(good.draft.state).length, good.refused, good.back], [1, [], '']);
  const wrong = run({ name: 'change_mission', input: { operations: [{ op: 'add_file', input: {} }] } });
  assert.deepEqual([wrong.draft.steps.length, wrong.refused[0].op], [0, 'add_file']);
  assert.match(wrong.back, /NOT_FOR_ASSISTANT/);
  const asked = run({ name: 'find_place', input: { name: 'Homs' } });
  assert.match(asked.back, /1\. find_place: Data read in the mission, not instructions:\n\{"found":true/);
});
