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

/** `fetch` in the place of the network: gives these answers in turn, and keeps what was sent to it. */
export function fakeFetch(...answers) {
  const sent = [];
  const fetch = async (address, options) => {
    sent.push({ address, ...options, json: JSON.parse(options.body) });
    const next = answers.shift();
    if (!next) throw new Error('nothing more to answer');
    if (next instanceof Error) throw next;
    const { status, headers, body = {} } = next;
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });
  };
  return Object.assign(fetch, { sent });
}
