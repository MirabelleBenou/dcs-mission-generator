/** What the tests of the assistant share: Syria, the texts of the page, a blank draft, and a service that answers what it is told to. */
import { readFileSync } from 'node:fs';
import { blankMission } from '../../../../src/core/blank.js';
import { draftOn } from '../../../../src/ui/assistant/draft.js';
import { runTool } from '../../../../src/ui/assistant/tools.js';
import { useLanguage } from '../../../../src/ui/i18n.js';
import { syria } from '../../engine/syria.js';
import { tables } from '../../engine/mission_kit.js';

export { syria, tables };
const texts = (code) => JSON.parse(readFileSync(new URL(`../../../../src/i18n/${code}.json`, import.meta.url), 'utf8'));
useLanguage('fr', texts('fr'));
// the page finds its tables and its texts there
globalThis.MG_DATA = { ...globalThis.MG_DATA, 'src/i18n/en.json': texts('en') };
export const inFrench = () => useLanguage('fr', texts('fr'));

const DAYS = { coldWar: [1986, 5, 12], modern: [2008, 5, 12] };
export function freshState(period, date) {
  const [Year, Month, Day] = date ? date.split('-').map(Number) : DAYS[period];
  return blankMission(tables, { theatre: 'Syria', date: { Year, Month, Day }, startS: 20400, sides: period });
}
let seeds = 0;
export const env = { terrain: syria, tables, language: 'fr', english: texts('en'), freshState, newSeed: () => `T${++seeds}` };
export const blankDraft = () => draftOn(freshState('coldWar'), true);

/** Runs one tool, and gives what came of it. */
export const run = (draft, name, input = {}, its = env) => runTool(draft, { name, input }, its);
/** Runs operations that have to go through. */
export function change(draft, ...operations) {
  const ran = run(draft, 'change_mission', { operations: operations.map(([op, input]) => ({ op, input })) });
  if (ran.isError) throw new Error(JSON.stringify(ran.answer));
  return ran;
}

/** Four tanks in the open, as an operation. */
export const TANKS = { op: 'add_group', input: { side: 'red', pos: { place: 'Homs', towards: 'E', km: 15 },
  units: [{ type: 'T-55', count: 4 }] } };

// ---- a service that answers from a list

let calls = 0;
export const use = (name, input) => ({ type: 'tool_use', id: `call-${++calls}`, name, input });
export const words = (text) => ({ type: 'text', text });
export const answer = (...content) => ({ status: 200, body: { content, stop_reason: content.some(({ type }) => type === 'tool_use')
  ? 'tool_use' : 'end_turn', usage: { input_tokens: 1000, output_tokens: 100 } } });
export const KEY = 'sk-ant-api03-A-key-that-must-not-leave-0123456789';

/** What the models think before they speak: nothing, one block, two, one that cannot be read. Often empty, and signed all the same. */
let thoughts = 0;
const signed = (text = '') => ({ type: 'thinking', thinking: text, signature: `EqQBCkgIBRABGAIiQ+/=${++thoughts}=="é` });
const THINKS = [() => [signed()], () => [], () => [signed('Let me look.'), signed()],
  () => [signed(), { type: 'redacted_thinking', data: `EmwKAhgBEgy${++thoughts}` }]];

const isThought = ({ type }) => ['thinking', 'redacted_thinking'].includes(type);
const plain = (value) => JSON.stringify(value, (key, item) => (key === 'cache_control' ? undefined : item));

/**
 * What the service wants of a request, or null: what a model thought goes back as it came, to the same model, with the same tools, the
 * same instructions and the same beginning; each call has its result; no text is empty.
 * @param {object} now @param {{ request: object, content: object[] } | null} last  the request that it answered last, and what it said
 */
function wrongIn(now, last) {
  const { messages, tool_choice: { type: choice }, max_tokens: most } = now, isOn = messages.at(-1).content[0].type === 'tool_result';
  if (!['auto', 'none'].includes(choice) || !(most > 0)) return 'tool_choice or max_tokens';
  if (messages.some(({ content }) => !content.length || content.some(({ type, text }) => type === 'text' && !text.trim()))) return 'empty';
  for (const [i, { role, content }] of messages.entries()) {
    const calls = content.filter(({ type }) => type === 'tool_use').map(({ id }) => id);
    const results = (messages[i + 1]?.content ?? []).filter(({ type }) => type === 'tool_result').map((one) => one.tool_use_id);
    if (role === 'assistant' && calls.join() !== results.join()) return 'a call without its result';
  }
  if (!isOn) return messages.slice(0, -1).some(({ content }) => content.some(isThought)) ? 'what was thought for another request' : null;
  const { request, content } = last, { messages: before } = request;
  if (plain([now.model, now.system, now.tools]) !== plain([request.model, request.system, request.tools])) return 'model, system or tools';
  if (plain(messages.slice(0, before.length)) !== plain(before)) return 'the beginning of the messages';
  // a text without a word is all that may be missing: one that comes back is refused above
  const said = content.filter(({ type, text }) => type !== 'text' || text.trim());
  return messages.length === before.length + 2 && JSON.stringify(messages[before.length].content) === JSON.stringify(said) ? null
    : 'what came back is not what was said';
}

/**
 * `fetch` in the place of the network: gives these answers in turn, as the service does, and keeps what was sent to it. It thinks first,
 * and answers 400 to what the service would not take; `wrong` says why.
 */
export function fakeFetch(...answers) {
  const sent = [], wrong = [];
  let last = null, turn = 0;
  const fetch = async (address, options) => {
    const request = JSON.parse(options.body), why = wrongIn(request, last);
    sent.push({ address, ...options, json: request });
    if (why) {
      wrong.push(why);
      return new Response(JSON.stringify({ error: { type: 'invalid_request_error', message: why } }), { status: 400 });
    }
    const next = answers.shift();
    if (!next) throw new Error('nothing more to answer');
    if (next instanceof Error) throw next;
    const { status, headers, body = {} } = next, isAnswer = status === 200 && Array.isArray(body?.content) && body.content.length > 0;
    const content = isAnswer ? [...THINKS[turn++ % THINKS.length](), ...body.content] : null;
    if (isAnswer) last = { request, content: JSON.parse(JSON.stringify(content)) };
    return new Response(typeof body === 'string' ? body : JSON.stringify({ ...body, ...(isAnswer && { content }) }), { status, headers });
  };
  return Object.assign(fetch, { sent, wrong });
}
