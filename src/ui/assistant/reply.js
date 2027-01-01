/**
 * An answer that somebody copied from another window: a list of calls, of operations, or an order, in JSON, with any prose around it. It
 * becomes calls of the same tools, which are checked in the same way. No DOM.
 */
import { Refusal } from '../../core/refusal.js';
import { isChanged } from './draft.js';
import { resultsToPaste } from './prompt.js';
import { forgetRefused } from './talk.js';
import { isTool, runTool } from './tools.js';

/** @returns {{ say: string, calls: { name: string, input: object }[] }}  Refused: NOTHING_TO_READ */
export function readReply(text) {
  for (const value of valuesIn(text)) {
    const reply = replyOf(value);
    if (reply) return { ...reply, say: reply.say || proseOf(text) };
  }
  throw new Refusal('NOTHING_TO_READ');
}

/** What stands before the first brace, when the answer does not say what it did. */
const proseOf = (text) => text.split(/```|[{[]/)[0].trim();

/** What somebody may paste by mistake is long, and has many braces. */
const MOST_READ = 400000, MOST_TRIED = 400;

/** Every JSON value of a text, the largest first where one holds another. */
function* valuesIn(given) {
  const text = given.slice(0, MOST_READ), asIs = parsed(text);
  if (asIs !== undefined) return void (yield asIs);
  for (let at = text.search(/[{[]/), tried = 0; at >= 0 && at < text.length && tried < MOST_TRIED; tried++) {
    const end = endOf(text, at), value = end > at ? parsed(text.slice(at, end)) : undefined;
    if (value !== undefined) yield value;
    const next = text.slice(value === undefined ? at + 1 : end).search(/[{[]/);
    if (next < 0) return;
    at = (value === undefined ? at + 1 : end) + next;
  }
}

/** Some windows turn the quotes of what is copied into curly ones. */
function parsed(text) {
  for (const one of [text, text.replace(/[“”]/g, '"')]) {
    try {
      return JSON.parse(one);
    } catch {
      // the next one
    }
  }
  return undefined;
}

/** Where the brace that opens at a place closes, strings apart; -1 when it does not. */
function endOf(text, from) {
  let depth = 0, isInText = false;
  for (let i = from; i < text.length; i++) {
    const char = text[i];
    if (isInText) {
      if (char === '\\') i++;
      else if (char === '"') isInText = false;
    } else if (char === '"') isInText = true;
    else if ('{['.includes(char)) depth++;
    else if ('}]'.includes(char) && --depth === 0) return i + 1;
  }
  return -1;
}

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isOperation = (value) => isObject(value) && typeof value.op === 'string';
const ORDER_WORDS = ['genre', 'objective', 'flights', 'difficulty'];

function replyOf(value) {
  const say = isObject(value) && typeof value.say === 'string' ? value.say.trim() : '';
  const list = Array.isArray(value) ? value : value?.calls;
  if (Array.isArray(list) && list.length && list.every((one) => isTool(one?.tool ?? one?.name)))
    return { say, calls: list.map(({ tool, name = tool, input = {} }) => ({ name, input })) };
  const change = (operations) => ({ name: 'change_mission', input: { operations } });
  if (Array.isArray(value)) return value.length && value.every(isOperation) ? { say, calls: [change(value)] } : null;
  if (!isObject(value)) return null;
  if (isOperation(value)) return { say, calls: [change([value])] };
  const calls = [...(isObject(value.order) ? [{ name: 'draw_mission', input: value.order }] : []),
    ...(Array.isArray(value.operations) && value.operations.length ? [change(value.operations)] : [])];
  if (calls.length || say) return { say, calls };
  return ORDER_WORDS.some((word) => Object.hasOwn(value, word)) ? { say, calls: [{ name: 'draw_mission', input: value }] } : null;
}

/**
 * Runs what was pasted on the draft. `back`: the text to paste in turn, when it asked to see something or when something was refused.
 * @returns {import('./talk.js').Answer & { back: string }}
 */
export function runReply({ say, calls }, { draft, env, onDoing = () => {} }) {
  const refused = [], results = [];
  let now = draft;
  for (const call of calls) {
    const ran = runTool(now, call, env);
    onDoing(ran.doing);
    now = ran.draft;
    if (ran.refused) refused.push(ran.refused);
    else if (!ran.isError) forgetRefused(refused, call);
    results.push({ name: call.name, answer: ran.answer, isError: ran.isError });
  }
  const wantsMore = results.some(({ isError }) => isError) || (results.length > 0 && !isChanged(now));
  return { draft: now, say, refused, short: null, spent: null, back: wantsMore ? resultsToPaste(results) : '' };
}
