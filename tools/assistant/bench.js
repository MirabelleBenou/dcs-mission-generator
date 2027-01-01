/**
 * The assistant on a bench, without a network: somebody, or another model, stands in for the one that the page calls. It is given the very
 * texts and the very tools of the page, and answers in files.
 *
 *   node tools/assistant/bench.js start <folder> --request 3            a request of requests.json, by its number
 *   node tools/assistant/bench.js start <folder> --text "…" [--lang fr|en] [--map Syria] [--miz file.miz]
 *   node tools/assistant/bench.js answer <folder> <file.json>           its answer: what comes next is printed
 *   node tools/assistant/bench.js next <folder> --text "…"              the person goes on
 *   node tools/assistant/bench.js show <folder>                         where things stand
 *
 * An answer is that of the API: `{ "content": [{ "type": "text", "text": "…" }, { "type": "tool_use", "id": "a", "name": "find_place",
 * "input": {} }] }`. The folder keeps the requests and the answers, and everything is played again from them each time. To run from the
 * root of the repository. Nothing is written anywhere else.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { blankMission } from '../../src/core/blank.js';
import { openMiz } from '../../src/core/miz.js';
import { loadTables } from '../../src/core/tables.js';
import { bareTerrain } from '../../src/terrain/bare.js';
import { openTerrain } from '../../src/terrain/terrain.js';
import { changesOf } from '../../src/ui/assistant/changes.js';
import { draftOn } from '../../src/ui/assistant/draft.js';
import { createTalk } from '../../src/ui/assistant/talk.js';
import { runTool } from '../../src/ui/assistant/tools.js';
import { useLanguage } from '../../src/ui/i18n.js';

const DAYS = { coldWar: '1986-05-12', modern: '2008-05-12' }, DAWN_S = 20400;
const json = (path) => JSON.parse(readFileSync(path, 'utf8'));

/** Everything is said: it is for the model to answer. */
class Waiting extends Error {}

const { values: options, positionals: [what, folder, file] } = parseArgs({ allowPositionals: true, options: { request: { type: 'string' },
  text: { type: 'string' }, lang: { type: 'string' }, map: { type: 'string' }, miz: { type: 'string' }, full: { type: 'boolean' } } });
const path = folder && join(folder, 'bench.json');

if (what === 'start') {
  const known = options.request ? json('tools/assistant/requests.json').find(({ id }) => id === Number(options.request)) : {};
  const [first, ...then] = known.say ?? [options.text];
  mkdirSync(folder, { recursive: true });
  save({ lang: options.lang ?? known.lang ?? 'fr', map: options.map ?? known.map ?? 'Syria', miz: options.miz ?? null,
    turns: [...(known.before ?? []).map((draw) => ({ before: draw })), { request: first, answers: [] }], then });
} else if (what === 'answer') {
  const bench = json(path), { content } = json(file);
  if (!Array.isArray(content)) throw new Error('an answer has a list `content`');
  bench.turns.at(-1).answers.push(content);
  save(bench);
} else if (what === 'next') {
  const bench = json(path), text = options.text ?? bench.then.shift();
  save({ ...bench, turns: [...bench.turns, { request: text, answers: [] }] });
} else if (what !== 'show' || !existsSync(path)) {
  throw new Error('start, answer, next or show, then a folder: see the head of this file');
}
await play(json(path), what === 'start' || options.full);

function save(bench) {
  writeFileSync(path, JSON.stringify(bench, null, 1));
}

/** Plays the whole of it again, and prints what the last answer brought. */
async function play({ lang, map, miz, turns, then }, isFirst) {
  useLanguage(lang, json(`src/i18n/${lang}.json`));
  const tables = loadTables(), index = json('data/terrain/index.json')[map];
  const terrain = index ? await openTerrain(new Uint8Array(readFileSync(`data/terrain/${index.file}`)), tables) : bareTerrain(map, tables);
  let seeds = 0, queue = [];
  const english = json('src/i18n/en.json'), newSeed = () => `BENCH-${++seeds}`;
  const env = { terrain, tables, language: lang, english, newSeed, freshState(period, date) {
    const [Year, Month, Day] = (date ?? DAYS[period]).split('-').map(Number);
    return blankMission(tables, { theatre: map, date: { Year, Month, Day }, startS: DAWN_S, sides: period });
  } };
  let asked = null, draft = miz ? draftOn(await openMiz(new Uint8Array(readFileSync(miz))))
    : draftOn(env.freshState('coldWar', null), true);
  const talk = createTalk({ async send(sent) {
    asked = sent;
    const content = queue.shift();
    if (!content) throw new Waiting();
    const isAsking = content.some(({ type }) => type === 'tool_use');
    return { content, stopReason: isAsking ? 'tool_use' : 'end_turn', usage: { input: 0, output: 0 } };
  } });
  for (const [i, { before, request, answers }] of turns.entries()) {
    const isNow = i === turns.length - 1;
    if (before) {
      for (const [name, input] of Object.entries(before)) draft = runTool(draft, { name, input }, env).draft;
      draft = draftOn(draft.state);
      continue;
    }
    queue = [...answers];
    try {
      const seen = draft, answer = await talk.ask({ request, draft, env });
      draft = answer.draft;
      if (!isNow) continue;
      console.log(`\n===== the person reads =====\n${answer.say}\n`);
      console.log(changesOf(draft, env, answer.refused, seen).map(({ part, text }) => `${part}: ${text}`).join('\n'));
      console.log(`\n(${answer.spent.turns} turns; ${then.length ? `the person goes on with: next ${folder}` : 'nothing more is asked'})`);
    } catch (error) {
      if (!(error instanceof Waiting)) throw error;
      if (isFirst) console.log(`===== system =====\n${asked.system}\n\n===== tools =====\n${asked.tools.map(shown).join('\n\n')}\n`);
      console.log(`===== message =====\n${asked.messages.at(-1).content.map(({ text, content }) => text ?? content).join('\n\n')}`);
      console.log(`\n(characters sent at this turn: ${JSON.stringify(asked).length})`);
    }
  }
}

function shown({ name, description, input_schema: schema }) {
  return `## ${name}\n${description}\ninput_schema: ${JSON.stringify(schema)}`;
}
