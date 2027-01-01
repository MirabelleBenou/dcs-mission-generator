/**
 * An answer that somebody copied from another window: a list of calls, of operations, or an order, in JSON, with any prose around it. It
 * becomes calls of the same tools, which are checked in the same way. No DOM.
 */
import { Refusal } from '../../core/refusal.js';
import { isShallow } from './claude.js';
import { isChanged } from './draft.js';
import { OWN_WORDS, resultsToPaste } from './prompt.js';
import { forgetRefused } from './talk.js';
import { isTool, runTool } from './tools.js';

/**
 * All that an answer holds, in its order: of two lists, both are read. Refused: NOTHING_TO_READ; OWN_TEXT, for the text that the page
 * prepared; CUT_REPLY, when a part of it cannot be read: half an answer would say nothing of the other half.
 * @returns {{ say: string, calls: { name: string, input: object }[] }}
 */
export function readReply(text) {
  if (text.includes(OWN_WORDS)) throw new Refusal('OWN_TEXT');
  const replies = [], seen = new Set();
  for (const { value, isBroken } of valuesIn(text)) {
    if (isBroken) seen.add(BROKEN);
    if (!isShallow(value)) throw new Refusal('CUT_REPLY');
    const reply = isBroken ? null : replyOf(value), said = JSON.stringify(value);
    // some windows give the same block twice
    if (reply && !seen.has(said)) replies.push(reply);
    seen.add(said);
  }
  if (!replies.length) throw new Refusal('NOTHING_TO_READ');
  if (seen.has(BROKEN)) throw new Refusal('CUT_REPLY');
  return { say: replies.map(({ say }) => say).filter(Boolean).join('\n') || proseOf(text), calls: replies.flatMap(({ calls }) => calls) };
}
const BROKEN = '';
/** What only calls have: a brace of the prose has none of it. */
const RE_CALLS = /["“”](calls|operations|op|tool|order)["“”]\s*:/;

/** What stands before the first brace, when the answer does not say what it did. */
const proseOf = (text) => text.split(/```|[{[]/)[0].trim();

/** What somebody may paste by mistake is long, and has many braces. */
const MOST_READ = 400000, MOST_TRIED = 400;

/** Every JSON value of a text, the largest first where one holds another, and what should have been one. */
function* valuesIn(given) {
  const text = given.slice(0, MOST_READ), asIs = parsed(text);
  if (asIs !== undefined) return void (yield { value: asIs });
  for (let at = text.search(/[{[]/), tried = 0; at >= 0 && at < text.length && tried < MOST_TRIED; tried++) {
    const end = endOf(text, at), value = end > at ? parsed(text.slice(at, end)) : undefined;
    if (value !== undefined) yield { value };
    else if (RE_CALLS.test(text.slice(at, end > at ? end : undefined))) yield { isBroken: true };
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
  // one that is no tool among others that are: it is refused, and said, like the rest
  if (Array.isArray(list) && list.some((one) => isTool(one?.tool ?? one?.name)))
    return { say, calls: list.map((one) => ({ name: String(one?.tool ?? one?.name), input: one?.input ?? {} })) };
  const change = (operations) => ({ name: 'change_mission', input: { operations } });
  if (Array.isArray(value)) return value.length && value.some(isOperation) ? { say, calls: [change(value)] } : null;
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
    if (ran.refused || !isTool(call.name)) refused.push(ran.refused ?? { op: call.name, error: { code: 'UNKNOWN_TOOL', params: {} } });
    else if (!ran.isError) forgetRefused(refused, call);
    results.push({ name: call.name, answer: ran.answer, isError: ran.isError });
  }
  const wantsMore = results.some(({ isError }) => isError) || (results.length > 0 && !isChanged(now));
  return { draft: now, say, refused, short: null, spent: null, back: wantsMore ? resultsToPaste(results) : '' };
}
