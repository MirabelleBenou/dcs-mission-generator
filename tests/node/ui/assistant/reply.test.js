import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groups } from '../../../../src/core/views.js';
import { readReply, runReply } from '../../../../src/ui/assistant/reply.js';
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
