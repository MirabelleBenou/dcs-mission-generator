/**
 * What the assistant can do, whoever plays him: an API, a text that somebody copies, or the bench of `tools/assistant`. Seven tools: read,
 * look for a place, measure a way, ask how an operation is written, draw, change, start again. They work on a draft and give the next one;
 * nothing here knows the mission that is on the screen. No DOM, so that it runs in Node too.
 *
 * @typedef {Object} Done   what came of one call
 * @property {import('./draft.js').Draft} draft   the next one, or the same
 * @property {object} answer     for the model, in plain JSON
 * @property {boolean} isError
 * @property {{ key: string, params: object }} doing   what the screen says of it, as the key of a text
 * @property {{ op: string, error: { code: string, params: object } } | null} refused
 */
import { fields } from '../../core/ops/define.js';
import { listOperations, runOperation } from '../../core/ops/registry.js';
import { weaponInfo } from '../../core/loadouts.js';
import { Refusal } from '../../core/refusal.js';
import { problemWith } from '../../core/schema.js';
import { clock } from '../../core/views.js';
import { everyTemplate, inUse } from '../../engine/templates.js';
import { localName } from '../names.js';
import { refusalText } from '../refusals.js';
import { drawnText } from '../why.js';
import { attempt, draftOn, isChanged } from './draft.js';
import { ORDER_HELP, drawOn, orderSchema } from './order.js';
import { PLACE_HELP, SAID_PLACE, findPlaces, pointOf, spotReport, told, wayReport, whereabouts, withPoints } from './places.js';
import { changeDraft, hisOperations, moreOf, operationNamed } from './put.js';
import { changeReport, drawReport } from './report.js';
import { inEnglish, warningSaid, withSentences, withoutScripts } from './said.js';
import { scriptsIn } from './scripts.js';
import { signature } from './signature.js';
import { missionSummary } from './summary.js';

const MOST_OPERATIONS = 60;

// ---- the questions

const LIST_TEMPLATES = { name: 'list_templates', summary: 'Lists the ready-made groups for `put_template`: id, name, side, role.',
  input: fields({ 'side?': { enum: ['blue', 'red'] }, 'year?': { type: 'integer' } }) };
const reading = () => [...listOperations().filter(({ kind }) => kind === 'read'), LIST_TEMPLATES];
const EQUIPS = ['payloads', 'weapons'];
const FAMILY_SIDES = { east: 'red', nato: 'blue' };

function templatesFor(state, { side, year = Number(clock(state).date.slice(0, 4)) }, { tables }) {
  const all = [...everyTemplate(tables), ...tables.templates.sites].filter((one) => !one.years || inUse(one, year));
  const lines = all.map(({ id, name, family, role }) => ({ id, name: localName(name), side: FAMILY_SIDES[family] ?? 'any', role }));
  return { year, templates: lines.filter((one) => !side || one.side === side || one.side === 'any') };
}

function read(draft, { question, input = {} }, env) {
  const own = reading().find(({ name }) => name === question), where = { state: draft.state, ...env }, asked = withPoints(where, input);
  if (question === LIST_TEMPLATES.name) {
    const problem = problemWith(own.input, asked);
    if (problem) throw new Refusal(problem.code, problem.params);
    return templatesFor(draft.state, asked, env);
  }
  if (question === 'describe_mission') return missionSummary(where, { isFresh: draft.isFresh && !isChanged(draft) });
  const { state: _, changed: __, warnings = [], ...found } = runOperation(where, question, asked);
  const answer = question === 'list_equipment' && EQUIPS.includes(asked.what) ? withWeaponNames(found, env) : found;
  if (answer.items) answer.items = answer.items.map((item) => located(item, env));
  // who asks for « F-16 » most often means the one that somebody can fly
  if (answer.types) answer.types = answer.types.toSorted((a, b) => Boolean(b.flyable) - Boolean(a.flyable));
  return { ...inOneLanguage(withSentences(answer, env.tables)), ...(warnings.length && { toKnow: warnings.map(warningSaid) }) };
}

/** DCS calls a weapon by a code that says nothing: each of them once, with its name and, when stations were asked, those that take it. */
function withWeaponNames(answer, { tables }) {
  const { items } = answer, all = new Map(), nameOf = (code) => weaponInfo(tables, code)?.name ?? code;
  for (const { station, weapons = [], pylons = {} } of items)
    for (const code of [...weapons, ...Object.values(pylons)]) all.set(code, [...(all.get(code) ?? []), ...(station ? [station] : [])]);
  if (!items.some(({ station }) => station))
    return { ...answer, names: Object.fromEntries([...all.keys()].map((code) => [code, nameOf(code)])) };
  return { weapons: Object.fromEntries([...all].map(([code, stations]) => [code, `${nameOf(code)}; stations ${stations.join(', ')}`])) };
}

/** The tables name things in both languages: one is enough. */
function inOneLanguage(value) {
  if (Array.isArray(value)) return value.map(inOneLanguage);
  if (typeof value !== 'object' || value === null) return value;
  const keys = Object.keys(value);
  if (keys.length === 2 && keys.includes('fr') && keys.includes('en')) return localName(value);
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, inOneLanguage(item)]));
}

/** A unit is where its group is, and says it by its group. */
const located = ({ country, groupName, ...item }, { terrain }) => (Number.isFinite(item.x) && item.groupId === undefined
  ? { ...item, where: whereabouts(terrain, item) } : item);

// ---- how an operation is written

function describe({ names }, { tables }) {
  const all = [...hisOperations(), ...reading()];
  return { operations: names.map((name) => {
    const op = all.find((one) => one.name === name);
    if (!op) return { name, unknown: true, allowed: hisOperations().map((one) => one.name) };
    const { summary, input, refuses = [], returns = {} } = op;
    return { name, does: summary, input: signature(input), ...moreOf(name, tables),
      refuses: Object.fromEntries(refuses.map(({ code, when }) => [code, when])), returns };
  }) };
}

const WRITTEN_WRONG = ['BAD_VALUE', 'UNKNOWN_FIELD', 'MISSING_FIELD'];

/** A refusal for the model: the code, what it is about, what it means, and how the input is written when it was written wrong. */
function refusedAnswer({ code, params }) {
  // what the draw says of itself is a sentence for the person: here it is said again, in English
  if (params?.because) return { refused: code, says: drawnText(params.reason), nothingChanged: true };
  const inner = code === 'OPERATION_FAILED' ? params : null, error = inner ?? { code, params }, name = (inner ?? params).op;
  const own = name && (operationNamed(name) ?? listOperations().find((one) => one.name === name));
  const when = own?.refuses?.find((one) => one.code === error.code)?.when;
  return { refused: error.code, ...(inner && { index: inner.index, op: inner.op }), params: error.params, says: refusalText(error),
    ...(when && { means: when }), ...(WRITTEN_WRONG.includes(error.code) && own && { input: signature(own.input) }), nothingChanged: true };
}

// ---- the seven tools

/** @type {Record<string, { description: () => string, input: Function, run: Function, doing: Function }>} */
const TOOLS = {
  read_mission: {
    description: () => 'Asks the mission something. It changes nothing. Questions, each with its `input`:\n'
      + reading().map(({ name, summary, input }) => `- ${name} ${signature(input)}: ${summary}`).join('\n')
      + `\nPOINT: \`{ x, y }\`, or better ${PLACE_HELP}.`,
    input: () => fields({ question: { enum: reading().map(({ name }) => name) }, 'input?': { type: 'object' } }),
    run: (draft, asked, env) => ({ draft, answer: inEnglish(env, () => read(draft, asked, env)) }),
    doing: ({ question }) => ({ key: DOING_READ[question] ?? 'assistant.does.read', params: {} }),
  },
  find_place: {
    description: () => 'Looks for a place by its name (towns, airfields, groups and zones of the mission; French and English names), and '
      + 'says what is there: the ground, the slope, the nearest road, the airfields and the groups around. With `towards` ("N", "NE"… or '
      + 'degrees) and `km`, the point that far from it; with `onRoad`, the nearest road from there.',
    input: () => fields({ name: { type: 'string', minLength: 1 }, 'towards?': { type: ['string', 'number'] },
      'km?': { type: 'number', minimum: 0, maximum: 1000 }, 'onRoad?': { type: 'boolean' },
      'around_km?': { type: 'number', minimum: 1, maximum: 200 } }),
    run(draft, { name, around_km: aroundKm, ...way }, env) {
      const where = { state: draft.state, ...env }, said = { place: name, ...way };
      const point = attempt(() => pointOf(where, said)), sameName = findPlaces(where, name).slice(0, 6).map((one) => told(where, one));
      if (point.error) return { draft, answer: { found: false, why: inEnglish(env, () => refusalText(point.error)), looksLike: sameName } };
      return { draft, answer: { found: true, ...spotReport(where, point, aroundKm), sameName } };
    },
    doing: ({ name }) => ({ key: 'assistant.does.place', params: { place: name } }),
  },
  measure_way: {
    description: () => 'How far one place is from another: straight, and by the roads that DCS drives its columns on. Each is '
      + `${PLACE_HELP}.`,
    input: () => fields({ from: SAID_PLACE, to: SAID_PLACE }),
    run(draft, { from, to }, env) {
      const where = { state: draft.state, ...env };
      return { draft, answer: wayReport(where, pointOf(where, from), pointOf(where, to)) };
    },
    doing: ({ from, to }) => ({ key: 'assistant.does.way', params: { from: from.place, to: to.place } }),
  },
  describe_operations: {
    description: () => 'Gives the exact input of operations, with what they refuse and what they return. Ask it before you use an '
      + 'operation for the first time.',
    input: () => fields({ names: { type: 'array', minItems: 1, maxItems: 12, items: { type: 'string' } } }),
    run: (draft, asked, env) => ({ draft, answer: describe(asked, env) }),
    doing: () => ({ key: 'assistant.does.learn', params: {} }),
  },
  draw_mission: {
    description: () => ORDER_HELP,
    input: ({ tables }) => orderSchema(tables),
    run(draft, asked, env) {
      const done = drawOn(draft, asked, env);
      if (done.ok) return { draft: done.draft, answer: drawReport(draft, done.draft, env) };
      if (done.error) throw new Refusal(done.error.code, done.error.params);
      throw new Refusal('NOTHING_DRAWN', { because: drawnText(done.refused[0]), reason: done.refused[0] });
    },
    doing: () => ({ key: 'assistant.does.draw', params: {} }),
  },
  change_mission: {
    description: () => 'Runs operations on the draft, in their order: all of them or none. `"$0.groupId"` in an input stands for what the '
      + 'first one returned under that name, `"$1.groupIds.0"` for the first of a list. A POINT '
      + `is \`{ x, y }\`, or better ${PLACE_HELP}. \`country\` may be left out: it is then the usual one of the side. A group that is put `
      + 'where the ground does not take it goes to the closest place within 3 km, and the answer says so.',
    input: () => fields({ operations: { type: 'array', minItems: 1, maxItems: MOST_OPERATIONS,
      items: fields({ op: { type: 'string', minLength: 1 }, 'input?': { type: 'object' } }) } }),
    run(draft, { operations }, env) {
      const done = changeDraft(draft, operations, env);
      if (!done.ok) throw new Refusal(done.error.code, done.error.params);
      return { draft: done.draft, answer: changeReport(draft, done, env) };
    },
    doing: ({ operations }) => ({ key: 'assistant.does.change', params: { n: operations.length } }),
  },
  start_again: {
    description: () => 'Drops all that you proposed since the mission as it is on the screen, and starts from there.',
    input: () => fields({}),
    run: (draft) => ({ draft: draftOn(draft.base, draft.isFresh), answer: { done: true } }),
    doing: () => ({ key: 'assistant.does.again', params: {} }),
  },
};

const DOING_READ = { describe_mission: 'assistant.does.mission', check_mission: 'assistant.does.check', list_types: 'assistant.does.types',
  list_templates: 'assistant.does.types', list_airbases: 'assistant.does.airbases' };
/** What changes the draft: a refusal there is worth telling the user. */
const CHANGES = ['draw_mission', 'change_mission'];

/** The steps that are new remember what their places were measured from: if it moves, they are no longer where they were asked. */
function aimedAt(next, draft, aims) {
  if (next === draft || !aims.length) return next;
  const own = [...new Set(aims)], withThem = (step) => (draft.steps.includes(step) ? step : Object.freeze({ ...step, aims: own }));
  return Object.freeze({ ...next, steps: Object.freeze(next.steps.map(withThem)) });
}

/** The tools as an API takes them. @param {import('./order.js').Env} env */
export const toolList = (env) => Object.entries(TOOLS).map(([name, { description, input }]) => (
  { name, description: description(), input_schema: input(env) }));

export const isTool = (name) => Object.hasOwn(TOOLS, name);

/** An answer goes out without a text of any script, be it of the mission before or after. */
const clean = (answer, ...drafts) => withoutScripts(answer, [...new Set(drafts.flatMap(({ state }) => scriptsIn(state)))]);

/**
 * Runs one call on a draft. What is refused is an answer too, and leaves the draft as it was.
 * @param {import('./draft.js').Draft} draft @param {{ name: string, input: object }} call @param {import('./order.js').Env} env
 * @returns {Done}
 */
export function runTool(draft, { name, input }, env) {
  const tool = isTool(name) ? TOOLS[name] : null, asked = input ?? {};
  const no = (error, doing) => ({ draft, answer: clean(inEnglish(env, () => refusedAnswer(error)), draft), isError: true, doing,
    refused: CHANGES.includes(name) ? { op: error.params?.op ?? name, error } : null });
  if (!tool) return no({ code: 'UNKNOWN_TOOL', params: { tool: String(name), allowed: Object.keys(TOOLS) } },
    { key: 'assistant.does.unknown', params: {} });
  const problem = problemWith(tool.input(env), asked);
  if (problem) return no(problem, { key: 'assistant.does.wrong', params: {} });
  const aims = [], done = attempt(() => tool.run(draft, asked, { ...env, aims })), doing = tool.doing(asked);
  return done.error ? no(done.error, doing) : { ...done, answer: clean(done.answer, draft, done.draft),
    draft: aimedAt(done.draft, draft, aims), isError: false, doing, refused: null };
}
