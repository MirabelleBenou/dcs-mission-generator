/** The talk with a service that plays exchanges: words, tools, errors, answers that are cut. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groups } from '../../../../src/core/views.js';
import { ADDRESS, MODELS, claudeService, dollarsAt, dollarsOf, modelOf } from '../../../../src/ui/assistant/claude.js';
import { LIMITS, MOST_TOKENS } from '../../../../src/ui/assistant/choices.js';
import { createPurse, leastLimit, turnsWithin } from '../../../../src/ui/assistant/purse.js';
import { MOST_TURNS, createTalk } from '../../../../src/ui/assistant/talk.js';
import { KEY, TANKS, answer, blankDraft, env, fakeFetch, tables, use, words } from './kit.js';


/** A talk over a fake network, with the seconds that it waited. */
function talkWith(...answers) {
  const fetch = fakeFetch(...answers), waited = [], wait = async (ms) => { waited.push(ms / 1000); };
  const service = claudeService({ fetch, keyOf: () => KEY, modelId: () => 'claude-sonnet-5-6', wait });
  return { talk: createTalk(service), sent: fetch.sent, wrong: fetch.wrong, waited };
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

test('what he thinks goes back as it came as long as the request lasts, and no further', async () => {
  const looks = Array.from({ length: 5 }, (_, i) => answer(use('find_place', { name: 'Homs', km: i + 0.5, towards: 'N' })));
  const { talk, sent, wrong } = talkWith(...looks, answer(use('change_mission', { operations: [TANKS] })), answer(words('Posés.')),
    answer(use('read_mission', { question: 'describe_mission' })), answer(words('Voilà.')));
  const blocksOf = (i) => sent[i].json.messages.flatMap(({ content }) => content), { draft } = await ask(talk);
  const thoughtsIn = (i) => blocksOf(i).filter(({ type }) => /thinking/.test(type)).length;
  assert.deepEqual([wrong, sent.length], [[], 7]);
  assert.ok(thoughtsIn(6) >= 5, 'several turns of thoughts are sent again');
  // another language, other tools: what comes before holds no thought that they would spoil
  await ask(talk, { draft, env: { ...env, tables: { ...tables, flotillas: { ...tables.flotillas, templates: [] } } } });
  assert.deepEqual([wrong, thoughtsIn(7)], [[], 0]);
  assertWhole(sent.at(-1).json.messages);
});

test('a text without a word does not go back: the service would refuse it', async () => {
  const blank = (text) => answer(words(text), use('find_place', { name: 'Homs' }), words('\n'));
  const { talk, sent, wrong } = talkWith(blank(''), blank('\n\n'), answer(words('Voilà.')), answer(words('Bonsoir.')));
  const { say, spent } = await ask(talk);
  await ask(talk);
  assert.deepEqual([say, spent.turns, wrong, sent.length], ['Voilà.', 3, [], 4]);
  const texts = sent.flatMap(({ json }) => json.messages.flatMap(({ content }) => content)).filter(({ type }) => type === 'text');
  assert.ok(texts.every(({ text }) => text.trim()));
});

test('a request that only thought, or that ends on a call, leaves a conversation that goes on', async () => {
  const thought = { status: 200, body: { content: [{ type: 'thinking', thinking: '', signature: 'x' }], stop_reason: 'max_tokens' } };
  const calls = answer(use('find_place', { name: 'Homs' }));
  const { talk, sent, wrong } = talkWith(thought, ...Array.from({ length: MOST_TURNS }, () => calls), answer(words('Voilà.')));
  assert.deepEqual([(await ask(talk)).short, (await ask(talk)).short], ['cut', 'turns']);
  await ask(talk);
  const { messages } = sent.at(-1).json;
  assert.deepEqual([wrong, messages[1].content, messages.at(-2).role], [[], [{ type: 'text', text: '…' }], 'assistant']);
  assertWhole(messages);
});

test('the model is that of the whole request, whatever is chosen meanwhile', async () => {
  const fetch = fakeFetch(answer(use('find_place', { name: 'Homs' })), answer(words('Voilà.')));
  let chosen = 'claude-sonnet-5-6';
  const talk = createTalk(claudeService({ fetch, keyOf: () => KEY, modelId: () => chosen, wait: async () => {} }));
  await ask(talk, { model: chosen, pause: async () => { chosen = 'claude-haiku-5-5'; } });
  assert.deepEqual([fetch.sent.map(({ json }) => json.model), fetch.wrong], [['claude-sonnet-5-6', 'claude-sonnet-5-6'], []]);
});

test('the service of these tests refuses what the real one refuses', async () => {
  const spoil = { tools: (body) => body.tools.pop(), system: (body) => { body.system[0].text += ' '; },
    model: (body) => { body.model = 'x'; },
    signature: (body) => { body.messages[1].content[0].signature += 'x'; }, thought: (body) => body.messages[1].content.shift(),
    beginning: (body) => { body.messages[0].content[0].text += ' '; } };
  for (const [what, change] of Object.entries(spoil)) {
    const fetch = fakeFetch(answer(use('find_place', { name: 'Homs' })), answer(words('Voilà.'))), passing = async (address, options) => {
      const body = JSON.parse(options.body);
      if (body.messages.length > 1) change(body);
      return fetch(address, { ...options, body: JSON.stringify(body) });
    };
    const talk = createTalk(claudeService({ fetch: passing, keyOf: () => KEY, modelId: () => SONNET, wait: async () => {} }));
    assert.equal(await codeOf(ask(talk)), 'BAD_REQUEST', what);
  }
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

test('a key of a whole organization is told apart from an account without money', async () => {
  const body = { error: { type: 'invalid_request_error', message: 'This request must include the anthropic-workspace-id header.' } };
  const { talk } = talkWith({ status: 400, body }, { status: 400, body: { error: { message: 'Your credit balance is too low.' } } });
  assert.deepEqual([await codeOf(ask(talk)), await codeOf(ask(talk))], ['NO_WORKSPACE', 'BAD_REQUEST']);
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

// ---- what it costs

const SONNET = 'claude-sonnet-5-6', HAIKU = 'claude-haiku-5-5', OPUS = 'claude-opus-5-6';
const costing = (usage, ...content) => {
  const one = answer(...content);
  one.body.usage = usage;
  return one;
};
const looks = (usage) => costing(usage, use('find_place', { name: 'Homs' }));

test('the price of a call is at most what the service bills: the cache that is written, and the price of a long call', () => {
  assert.equal(dollarsOf(SONNET, { input: 1e6, output: 1e6 }), 12);
  assert.equal(dollarsOf(SONNET, { input: 1e6, output: 0, written: 1e6 }), 2.5);
  assert.ok(Math.abs(dollarsOf(HAIKU, { input: 1e5, output: 1000 }) - 0.0105) < 1e-9);
  assert.ok(Math.abs(dollarsOf(HAIKU, { input: 2e5, output: 1000 }) - 0.1025) < 1e-9);
  assert.equal(dollarsOf(OPUS, { input: 1e6, output: 1e6, written: 1e6 }), 25);
  assert.equal(dollarsAt(null, { input: 1, output: 1 }), null, 'a model to come, whose price is not known');
});

test('a request never costs more than its limit, whatever grows: the end of it is counted before it is asked for', async () => {
  for (const [model, limit] of [[SONNET, 0.25], [SONNET, 0.5], [SONNET, 2], [HAIKU, 0.1], [HAIKU, 0.25], [OPUS, 0.5], [OPUS, 2]]) {
    const purse = createPurse({ model, limit }), paid = { dollars: 0 };
    // a service that says all that it may, over messages that grow, and that counts three letters in a token
    const fetch = async (_, { body }) => {
      const { max_tokens: most, tool_choice: { type } } = JSON.parse(body), input = Math.ceil(body.length / 3);
      const usage = { input_tokens: 100, cache_creation_input_tokens: input - 100, output_tokens: most };
      paid.dollars += dollarsOf(model, { input, written: input - 100, output: most });
      const content = type === 'none' ? [words('Je conclus.')] : [use('find_place', { name: 'Homs', around_km: 100 })];
      return new Response(JSON.stringify({ content, stop_reason: type === 'none' ? 'end_turn' : 'tool_use', usage }));
    };
    const talk = createTalk(claudeService({ fetch, keyOf: () => KEY, modelId: () => model, wait: async () => {} }));
    const { spent, say } = await ask(talk, { purse });
    assert.ok(paid.dollars <= limit, `${model} ${limit}: ${paid.dollars}`);
    assert.equal(say, 'Je conclus.', `${model} ${limit}: the last word was kept for`);
    assert.ok(Math.abs(purse.spent.dollars - paid.dollars) < 1e-9 && spent.turns > 0);
  }
});

test('when there is no room for one more answer, it ends with what was done, and says why', async () => {
  const dear = costing({ input_tokens: 110000, output_tokens: 300 }, use('change_mission', { operations: [TANKS] }));
  const { talk, sent } = talkWith(dear, answer(words('Trop tard.')));
  const { short, draft } = await ask(talk, { purse: createPurse({ model: SONNET, limit: 0.25 }) });
  assert.deepEqual([short, groups(draft.state).length, sent.length], ['cost', 1, 1]);
  const tokens = createPurse({ model: 'to come', limit: 2, price: null });
  const many = talkWith(looks({ input_tokens: 195000, output_tokens: 100 }), answer(words('x')));
  await ask(many.talk, { purse: tokens });
  assert.ok(tokens.spent.tokens <= 200000 && tokens.spent.dollars === null, 'of a model without a price, tokens are the limit');
});

test('what comes from the cache of the service is read all the same, and counts', async () => {
  const usage = { input_tokens: 1000, cache_creation_input_tokens: 4000, cache_read_input_tokens: 46000, output_tokens: 1000 };
  const purse = createPurse({ model: SONNET, limit: 2 }), { talk } = talkWith(costing(usage, words('Voilà.')));
  const { spent } = await ask(talk, { purse });
  assert.deepEqual([spent.input, purse.spent.tokens], [51000, 52000]);
  assert.ok(Math.abs(purse.spent.dollars - dollarsOf(SONNET, { input: 51000, written: 4000, output: 1000 })) < 1e-9);
});

test('the last word is asked for only when there is money for it, and holds no more than what is left', () => {
  for (const { id: model } of MODELS) for (const limit of LIMITS) {
    const { price } = modelOf(model), again = 20000, rooms = [];
    for (let share = 0; share <= 1; share += 0.05) {
      const purse = createPurse({ model, limit });
      purse.pay({ input: Math.floor(limit * share / price.input * 1e6), output: 0 });
      purse.pay({ input: again, output: 0 });
      const { dollars } = purse.spent, room = purse.next(0, true);
      rooms.push(room);
      if (!room) continue;
      assert.ok(room.most >= 1000 && room.isLast, `${model} ${limit}: room for a few sentences, or nothing`);
      assert.ok(dollars + dollarsAt(price, { input: again, written: again, output: room.most }) <= limit, `${model} ${limit} ${share}`);
    }
    assert.equal(rooms.at(-1), null, `${model} ${limit}: nothing is left`);
  }
});

test('a model whose price nobody knows stops at so many tokens, its last word with them', async () => {
  const purse = createPurse({ model: 'to come', limit: 2, price: null }), rooms = [];
  let letters = 40000;
  for (let room = purse.next(letters, false); room && rooms.length < 20; room = purse.next(letters, false)) {
    rooms.push(room);
    purse.pay({ input: letters / 2, output: room.most }, room.most * 2);
    letters += room.most * 2 + 1000;
    if (room.isLast) break;
  }
  assert.ok(rooms.length > 2 && rooms.at(-1).isLast, 'it is told when to conclude');
  assert.ok(purse.spent.tokens <= MOST_TOKENS && purse.spent.tokens > MOST_TOKENS / 2, String(purse.spent.tokens));
  assert.equal(purse.next(letters, true), null);
});

test('a limit that would not let him do anything is said before anything goes out', async () => {
  for (const { id: model } of MODELS) {
    const least = leastLimit(model), { talk, sent } = talkWith(answer(words('Voilà.')), answer(words('Voilà.')));
    assert.ok(LIMITS.includes(least), model);
    for (const limit of LIMITS) {
      const before = sent.length, code = await codeOf(ask(talk, { purse: createPurse({ model, limit }), model }));
      if (code) assert.deepEqual([code, sent.length, limit < least], ['LIMIT_TOO_LOW', before, true], `${model} ${limit}`);
      else break;
    }
  }
  assert.deepEqual([leastLimit(HAIKU), leastLimit(SONNET) <= 0.25, leastLimit(OPUS) <= 0.5], [0.1, true, true]);
});

test('what a limit is enough for is known beforehand: nothing under the least one, and more with more money', () => {
  for (const { id: model } of MODELS) {
    const turns = LIMITS.map((limit) => turnsWithin(model, limit)), least = leastLimit(model);
    LIMITS.forEach((limit, i) => assert.equal(turns[i] > 0, limit >= least, `${model} ${limit}`));
    assert.deepEqual(turns, [...turns].sort((a, b) => a - b));
  }
});

test('the oldest requests give way before the limit does, and the last one stays', async () => {
  const long = 'Un long récit. '.repeat(3000), some = Array.from({ length: 5 }, () => answer(words(long)));
  const { talk, sent, wrong } = talkWith(...some, answer(words('Voilà.')));
  for (let i = 0; i < 5; i++) await ask(talk);
  await ask(talk, { purse: createPurse({ model: SONNET, limit: 0.25 }), model: SONNET });
  const { messages } = sent.at(-1).json;
  assert.ok(messages.length >= 3 && messages.length < 11, String(messages.length));
  assert.deepEqual(wrong, []);
});

test('what was paid counts, even when nothing comes of the request', async () => {
  const purse = createPurse({ model: SONNET, limit: 2 }), down = { status: 500 };
  const first = looks({ input_tokens: 10000, output_tokens: 100 });
  const { talk } = talkWith(first, down, down, down, down);
  assert.equal(await codeOf(ask(talk, { purse })), 'BUSY');
  assert.ok(Math.abs(purse.spent.dollars - 0.021) < 1e-9);
  const cut = createPurse({ model: SONNET, limit: 2 }), gone = talkWith(first, new TypeError('gone'));
  assert.equal(await codeOf(ask(gone.talk, { purse: cut })), 'NETWORK');
  assert.ok(cut.spent.dollars > 0.1, 'nobody knows what became of the last one: it counts in full');
});

test('what the service gives is checked before anything is made of it', async () => {
  const deep = [];
  for (let i = 0, at = deep; i < 200; i++) at.push(at = []);
  const wrong = [null, [], { content: 3 }, { content: [3] }, { content: [{ type: 'text' }] }, { content: [{ type: 'tool_use', name: 7 }] },
    { content: [{ type: 'tool_use', id: 'a', name: 'find_place', input: { name: deep } }] }];
  for (const body of wrong) {
    const { talk } = talkWith({ status: 200, body: JSON.stringify(body) });
    assert.equal(await codeOf(ask(talk)), 'NOT_READ', String(body));
  }
});

test('the key goes to one address: a service that sends elsewhere is not followed', async () => {
  const { talk, sent } = talkWith(answer(words('Bonjour.')));
  await ask(talk);
  assert.deepEqual([sent[0].redirect, sent[0].address], ['error', ADDRESS]);
});
