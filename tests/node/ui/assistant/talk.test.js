/** The talk with a service that plays exchanges: words, tools, errors, answers that are cut. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groups } from '../../../../src/core/views.js';
import { ADDRESS, claudeService, dollarsOf } from '../../../../src/ui/assistant/claude.js';
import { isTooMuch } from '../../../../src/ui/assistant/choices.js';
import { MOST_TURNS, createTalk } from '../../../../src/ui/assistant/talk.js';
import { KEY, TANKS, answer, blankDraft, env, fakeFetch, use, words } from './kit.js';


/** A talk over a fake network, with the seconds that it waited. */
function talkWith(...answers) {
  const fetch = fakeFetch(...answers), waited = [], wait = async (ms) => { waited.push(ms / 1000); };
  const service = claudeService({ fetch, keyOf: () => KEY, modelId: () => 'claude-sonnet-5-6', wait });
  return { talk: createTalk(service), sent: fetch.sent, waited };
}
const ask = (talk, more = {}) => talk.ask({ request: 'Pose des chars près de Homs.', draft: blankDraft(), env, ...more });
const codeOf = async (promise) => promise.then(() => null, ({ code }) => code);
/** What the service asks of a conversation: each call has its result, in the next message, and the two take turns. */
function assertWhole(messages) {
  messages.forEach(({ role, content }, i) => {
    assert.equal(role, i % 2 ? 'assistant' : 'user');
    const calls = content.filter(({ type }) => type === 'tool_use').map(({ id }) => id);
    const results = (messages[i + 1]?.content ?? []).filter(({ type }) => type === 'tool_result').map((one) => one.tool_use_id);
    if (i < messages.length - 1) assert.deepEqual(results, calls);
  });
}

test('he looks, he changes the draft, he answers', async () => {
  const { talk, sent } = talkWith(answer(use('find_place', { name: 'Homs' })), answer(use('change_mission', { operations: [TANKS] })),
    answer(words('Quatre chars à l’est de Homs.')));
  const doings = [], { draft, say, refused, short, spent } = await ask(talk, { onDoing: ({ key }) => doings.push(key) });
  assert.equal(groups(draft.state).length, 1);
  assert.deepEqual([say, refused, short], ['Quatre chars à l’est de Homs.', [], null]);
  assert.deepEqual([spent.turns, spent.input, spent.output], [3, 3000, 300]);
  assert.deepEqual(doings, ['assistant.does.place', 'assistant.does.change']);
  assertWhole(sent.at(-1).json.messages);
});

test('each request goes to the service alone, with the key in its header, the fixed part marked to be kept', async () => {
  const { talk, sent } = talkWith(answer(words('Bonjour.')));
  await ask(talk);
  const [{ address, method, headers, credentials, body, json }] = sent;
  assert.deepEqual([address, method, credentials], [ADDRESS, 'POST', 'omit']);
  assert.equal(new URL(address).host, 'api.anthropic.com');
  assert.deepEqual(headers, { 'content-type': 'application/json', 'x-api-key': KEY, 'anthropic-version': '2023-06-01',
    'anthropic-dangerous-direct-browser-access': 'true' });
  assert.ok(!body.includes(KEY));
  assert.deepEqual(Object.keys(json).sort(), ['max_tokens', 'messages', 'model', 'system', 'tool_choice', 'tools']);
  assert.deepEqual(json.system[0].cache_control, { type: 'ephemeral' });
  assert.ok(json.tools.every((tool) => Object.keys(tool).sort().join() === 'description,input_schema,name'));
});

test('he remembers what was said, and a second request comes after the first', async () => {
  const { talk, sent } = talkWith(answer(use('change_mission', { operations: [TANKS] })), answer(words('Posés.')), answer(words('Voilà.')));
  const { draft } = await ask(talk);
  await talk.ask({ request: 'Plus loin.', draft, env, news: 'The person dropped it.' });
  const { messages } = sent.at(-1).json;
  assertWhole(messages);
  assert.equal(messages.length, 5);
  assert.match(messages[4].content[0].text, /^\[The person dropped it\.\]\n[^]*T-55[^]*Plus loin\.$/);
  talk.forget();
});

test('what the service refuses is told apart, and nothing is left of the request', async () => {
  for (const [status, code] of [[400, 'BAD_REQUEST'], [401, 'BAD_KEY'], [403, 'NOT_ALLOWED'], [404, 'NO_MODEL'], [413, 'TOO_LONG']]) {
    const { talk, sent, waited } = talkWith(answer(use('change_mission', { operations: [TANKS] })),
      { status, body: { error: { message: KEY } } },
      answer(words('Bonjour.')));
    assert.equal(await codeOf(ask(talk)), code);
    assert.deepEqual(waited, []);
    await ask(talk);
    assert.equal(sent.at(-1).json.messages.length, 1, 'the conversation is as it was before');
  }
});

test('a service that is busy is asked again, later and later, then given up', async () => {
  const busy = (status, headers) => ({ status, headers, body: {} });
  const once = talkWith(busy(529), busy(429, { 'retry-after': '7' }), answer(words('Me voilà.')));
  assert.equal((await ask(once.talk)).say, 'Me voilà.');
  assert.deepEqual(once.waited, [2, 7]);
  const never = talkWith(busy(529), busy(500), busy(529), busy(529), answer(words('Trop tard.')));
  assert.equal(await codeOf(ask(never.talk)), 'BUSY');
  assert.deepEqual(never.waited, [2, 6, 15]);
  const long = talkWith(busy(429, { 'retry-after': '3600' }));
  assert.equal(await codeOf(ask(long.talk)), 'TOO_MANY');
  assert.deepEqual(long.waited, [], 'nobody waits for an hour');
});

test('no network, no key, an answer that is not one, a model that will not', async () => {
  assert.equal(await codeOf(ask(talkWith(new TypeError('Failed to fetch')).talk)), 'NETWORK');
  assert.equal(await codeOf(ask(talkWith({ status: 200, body: '<html>' }).talk)), 'NOT_READ');
  assert.equal(await codeOf(ask(talkWith({ status: 200, body: { content: null } }).talk)), 'NOT_READ');
  assert.equal(await codeOf(ask(talkWith({ status: 200, body: { content: [], stop_reason: 'refusal' } }).talk)), 'REFUSED');
  const service = claudeService({ fetch: () => assert.fail('nothing goes out'), keyOf: () => null, modelId: () => 'x', async wait() {} });
  assert.equal(await codeOf(ask(createTalk(service))), 'NO_KEY');
});

test('an answer that is cut runs no call that lacks its end', async () => {
  const cut = answer(use('find_place', { name: 'Homs' }), use('change_mission', {}));
  cut.body.stop_reason = 'max_tokens';
  const { talk, sent } = talkWith(cut, answer(words('Je reprends.')));
  const { draft, short } = await ask(talk), results = sent.at(-1).json.messages.at(-1).content;
  assert.deepEqual(results.map((one) => Boolean(one.is_error)), [false, true]);
  assert.match(results[1].content, /cut/);
  assert.deepEqual([draft.steps.length, short], [0, null]);
  const last = answer(words('Trois pho'));
  last.body.stop_reason = 'max_tokens';
  assert.equal((await ask(talkWith(last).talk)).short, 'cut');
});

test('a tool that does not exist and an input written wrong are answered, and he goes on', async () => {
  const { talk, sent } = talkWith(answer(use('open_file', { path: 'C:/' }), use('find_place', { nom: 'Homs' })), answer(words('Pardon.')));
  const { say, refused } = await ask(talk), results = sent.at(-1).json.messages.at(-1).content;
  assert.deepEqual([say, refused, results.every((one) => one.is_error)], ['Pardon.', [], true]);
  assert.match(results[0].content, /UNKNOWN_TOOL/);
  assert.match(results[1].content, /MISSING_FIELD|UNKNOWN_FIELD/);
});

test('a batch half refused changes nothing; what was refused is told, unless it was done another way', async () => {
  const wrong = { op: 'set_unit', input: { unitId: 99, type: 'T-55' } }, half = use('change_mission', { operations: [TANKS, wrong] });
  const { talk } = talkWith(answer(half), answer(words('Impossible.')));
  const first = await ask(talk);
  assert.deepEqual([groups(first.draft.state).length, first.refused.map(({ op }) => op)], [0, ['set_unit']]);
  const righted = use('change_mission', { operations: [TANKS, { op: 'set_unit', input: { unitId: '$0.unitIds.0', type: 'T-72B' } }] });
  const second = await ask(talkWith(answer(half), answer(righted), answer(words('Fait.'))).talk);
  assert.deepEqual([groups(second.draft.state).length, second.refused], [1, []]);
});

test('« Stop » ends it at once, and the draft is as before', async () => {
  const stopper = new AbortController();
  const { talk } = talkWith(answer(use('change_mission', { operations: [TANKS] })), answer(words('Fini.')));
  assert.equal(await codeOf(ask(talk, { signal: stopper.signal, pause: async () => stopper.abort() })), 'STOPPED');
});

test('he has twelve turns: the last one has no tool, and he concludes', async () => {
  const looks = Array.from({ length: MOST_TURNS - 1 }, () => answer(use('find_place', { name: 'Homs' })));
  const { talk, sent } = talkWith(...looks, answer(words('J’ai cherché.')));
  const { say, short, spent } = await ask(talk);
  assert.deepEqual([say, short, spent.turns, sent.length], ['J’ai cherché.', 'turns', 12, 12]);
  assert.deepEqual(sent.map(({ json }) => json.tool_choice.type), [...Array(11).fill('auto'), 'none']);
});

test('a request has a cost that it does not go beyond, as the answers count it', async () => {
  const choices = { model: 'claude-sonnet-5-6', limit: 0.1 }, dear = answer(use('find_place', { name: 'Homs' }));
  dear.body.usage = { input_tokens: 1000, cache_read_input_tokens: 40000, cache_creation_input_tokens: 9000, output_tokens: 100 };
  const { talk, sent } = talkWith(dear, answer(words('Je conclus.')));
  const { short, spent } = await ask(talk, { isTooMuch: (so) => isTooMuch(choices, so) });
  assert.deepEqual([short, sent.length, spent.input], ['cost', 2, 51000]);
  assert.equal(dollarsOf('claude-sonnet-5-6', { input: 1e6, output: 1e6 }), 12);
  assert.equal(dollarsOf('claude-haiku-5-5', { input: 2e5, output: 0 }, 150000), null, 'past what the page knows the price of');
  assert.equal(dollarsOf('claude-opus-5-6', { input: 1, output: 1 }), null);
  assert.ok(isTooMuch({ model: 'claude-opus-5-6', limit: 2 }, { input: 200000, output: 0, largest: 9 }), 'then tokens are the limit');
});
