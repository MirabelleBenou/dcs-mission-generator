/** The triggers: the sentences of the assistant, the scripts of the user, and the list of all there is. */
import { Refusal } from '../refusal.js';
import { describeTrigger, missingIn } from '../triggers/describe.js';
import { problemsOf, requireNotDoneYet } from '../triggers/check.js';
import { rulesOf } from '../triggers/lists.js';
import { notesOf } from '../triggers/notes.js';
import { nextSentenceId, removeSentence, sentencesOf, writeSentence } from '../triggers/ours.js';
import { completeValues, recipeOf, trapsOf } from '../triggers/recipes.js';
import { LOAD_AT, SCRIPTS } from '../triggers/sentences.js';
import { addScript, changeScript, removeScript, reorderScripts, scriptsOf, warningsOfScript } from '../triggers/user-scripts.js';
import { ID, NAME, REFUSALS, SIDE, TEXT, defineOp, fields } from './define.js';

const VALUES = { type: 'object' }; // each recipe has its own schema, made from its row of the table

/**
 * What a sentence refuses in its values, besides what its schema does (BAD_VALUE, MISSING_FIELD, UNKNOWN_FIELD). Any operation of this file
 * that writes also refuses TRIGGERS_OUT_OF_STEP: the two lists of triggers of the file do not agree, and one could be lost.
 */
const ofValues = [
  REFUSALS.notFound,
  { code: 'NOT_FOR_CATEGORY', when: 'the blank does not take this kind of group; `allowed` says which' },
  { code: 'CANNOT_BE_SEEN', when: 'no condition of DCS sees this target destroyed: a runway, or a target without a zone' },
  { code: 'KEPT_AS_IS', when: 'the place is a zone that follows a unit' },
  { code: 'NOT_ON_FOOT', when: 'the men that are carried are not all infantry; `type` says which' },
  { code: 'NOT_A_LOAD', when: 'the static is no crate: nobody can sling it' },
  { code: 'BAD_GROUND', when: 'an aircraft could not land where the men get off, or they could not stand around' },
  REFUSALS.outside,
  { code: 'LOAD_ALREADY_THERE', when: 'the crate stands where it is to be delivered: DCS would count it as delivered at once' },
  {
    code: 'CARRIED_COUNTS_AS_DEAD',
    when: 'one sentence takes a group aboard, another waits for its end: DCS counts it as destroyed as soon as it climbs aboard',
  },
  { code: 'NOTHING_TO_DO', when: 'the sentence has no text and no points left: DCS takes such a trigger away' },
];
const NOT_OURS = {
  code: 'NOT_OURS',
  when: 'the sentence was changed in the DCS editor since: it is kept as it is; or it loads the scripts, which have their own operations',
};
const TRIGGER_RETURNS = {
  sentenceId: 'its id, which does not change',
  values: 'its values, with nothing left out',
  traps: 'what to know, as codes',
};

/** One of our sentences by its id. Refused: NOT_OURS when the mission no longer says it, NOT_FOUND. */
function findSentence({ state, tables }, id) {
  const sentence = sentencesOf(state, tables).find((one) => one.id === id && one.recipe !== SCRIPTS);
  if (sentence) return sentence;
  throw new Refusal(notesOf(state).some((note) => note?.id === id) ? 'NOT_OURS' : 'NOT_FOUND', { kind: 'sentence', id });
}

/** Those that only speak and count. */
const ONLY_SAY = ['groupDestroyed', 'loadDelivered', 'troopsArrived'];

function requireSomethingToDo({ recipe, values }) {
  if (ONLY_SAY.includes(recipe) && !values.text && !values.points) throw new Refusal('NOTHING_TO_DO', { recipe });
}

function write(ctx, draft, old, how) {
  requireSomethingToDo(draft);
  requireNotDoneYet(ctx, draft, old);
  const { state, sentence } = writeSentence(ctx, ctx.state, draft, old, how),
    { id, values, made } = sentence;
  const touched = [
    { kind: 'sentence', id },
    ...[...new Set([values.spawnId, old?.values.spawnId])].filter(Boolean).map((group) => ({ kind: 'group', id: group })),
    ...[made.zoneId, made.fromZoneId].filter(Boolean).map((zone) => ({ kind: 'zone', id: zone })),
    ...[...new Set([...(made.groupIds ?? []), ...(old?.made.groupIds ?? [])])].map((group) => ({ kind: 'group', id: group })),
  ];
  return { state, changed: touched, warnings: problemsOf(state, sentence), sentenceId: id, values, traps: trapsOf(ctx.tables, sentence) };
}

export const addTrigger = defineOp({
  name: 'add_trigger',
  summary: 'Adds one of our sentences, with its blanks filled in. It writes conditions and actions of the DCS editor, no script.',
  input: fields({ recipe: NAME, 'name?': NAME, values: VALUES }),
  refuses: [{ code: 'UNKNOWN_RECIPE', when: 'there is no such sentence; `allowed` gives them' }, ...ofValues],
  returns: TRIGGER_RETURNS,
  run(ctx, { recipe, name, values }) {
    const { title } = recipeOf(ctx.tables, recipe),
      complete = completeValues(ctx, recipe, values);
    return write(ctx, { id: nextSentenceId(ctx.state, ctx.tables), recipe, name: name ?? title.en, values: complete }, null);
  },
});

export const setTrigger = defineOp({
  name: 'set_trigger',
  summary:
    'Changes some blanks of a sentence; null empties one. Without `values`, writes it again: a zone that was moved goes back to its place.',
  input: fields({ sentenceId: ID, 'name?': NAME, 'values?': VALUES }),
  refuses: [NOT_OURS, ...ofValues],
  returns: TRIGGER_RETURNS,
  run(ctx, { sentenceId, name, values }) {
    const old = findSentence(ctx, sentenceId),
      given = Object.entries({ ...old.values, ...values }).filter(([, value]) => value !== null),
      complete = completeValues(ctx, old.recipe, Object.fromEntries(given));
    return write(ctx, { id: old.id, recipe: old.recipe, name: name ?? old.name, values: complete }, old, { afresh: !values && !name });
  },
});

export const deleteTrigger = defineOp({
  name: 'delete_trigger',
  summary:
    'Takes a sentence away, with its texts, its zones and its own groups. The group that waited for it starts with the mission again.',
  input: fields({ sentenceId: ID }),
  refuses: [REFUSALS.notFound, NOT_OURS],
  run(ctx, { sentenceId }) {
    const old = findSentence(ctx, sentenceId),
      called = [old.values.spawnId, ...(old.made.groupIds ?? [])].filter(Boolean);
    const changed = [{ kind: 'sentence', id: old.id }, ...called.map((id) => ({ kind: 'group', id }))];
    return { state: removeSentence(ctx, ctx.state, old), changed };
  },
});

export const listTriggers = defineOp({
  name: 'list_triggers',
  kind: 'read',
  summary:
    'Lists the sentences, the triggers of the file in plain words, and the scripts of the user in the order they load. With `untold`, ' +
    'the names that players of a side must not read, it says which sentence gives one away.',
  input: fields({ 'untold?': fields({ side: SIDE, names: { type: 'array', items: TEXT } }) }),
  returns: {
    sentences:
      '`{ id, recipe, name, values, places, zoneId, fromZoneId, groupIds, traps, problems }`; `zoneId`: the zone that is its own, or ' +
      'null; `fromZoneId`: where troops are taken aboard, or the wider zone of a fight; `groupIds`: the groups that are its own',
    fromFile: '`{ index, name, kind, event, conditions, actions, missing }`, kept as they are',
    scripts: '`{ name, loadAt, problems }`',
  },
  run({ state, tables }, { untold }) {
    const ours = sentencesOf(state, tables),
      places = new Set(ours.flatMap((sentence) => sentence.places));
    const others = rulesOf(state)
      .map((rule, i) => i + 1)
      .filter((index) => !places.has(index));
    return {
      sentences: ours.filter(({ recipe }) => recipe !== SCRIPTS).map((sentence) => sentenceView(state, tables, sentence, untold)),
      fromFile: others.map((index) => describeTrigger(state, index, tables)).map((view) => ({ ...view, missing: missingIn(view) })),
      scripts: scriptsOf(state, tables).map((script) => ({ ...script, problems: warningsOfScript(state, script) })),
    };
  },
});

function sentenceView(state, tables, sentence, untold) {
  const { id, recipe, name, values, places, made } = sentence;
  const traps = trapsOf(tables, sentence);
  const own = { zoneId: made.zoneId ?? null, fromZoneId: made.fromZoneId ?? null, groupIds: made.groupIds ?? [] };
  return { id, recipe, name, values, places, ...own, traps, problems: problemsOf(state, sentence, untold, tables) };
}

const SCRIPTS_CHANGED = [{ kind: 'mission', id: 'scripts' }];

export const addFile = defineOp({
  name: 'add_file',
  summary: 'Puts a script that the user chose in the mission, loaded at its start or one second after, once the libraries are there.',
  input: fields({ name: NAME, text: TEXT, 'loadAt?': { enum: LOAD_AT } }),
  refuses: [
    { code: 'BAD_LUA', when: 'DCS could not read it; `line` and `why` say where and what' },
    { code: 'LUA_LIMIT', when: 'it has more than Lua takes: 200 local variables, 60 upvalues, 200 levels; `limit` says which' },
    { code: 'BAD_NAME', when: 'the name is not letters, digits, spaces and . _ - ( ), with .lua at the end' },
    REFUSALS.nameTaken,
  ],
  run(ctx, input) {
    const state = addScript(ctx, input),
      warnings = warningsOfScript(state, input).map((warning) => ({ ...warning, refs: [] }));
    return { state, changed: SCRIPTS_CHANGED, warnings };
  },
});

export const setFile = defineOp({
  name: 'set_file',
  summary: 'Gives another text to a script of the user, or loads it at another time.',
  input: fields({ name: NAME, 'text?': TEXT, 'loadAt?': { enum: LOAD_AT } }),
  refuses: [
    REFUSALS.notFound,
    { code: 'BAD_LUA', when: 'DCS could not read the new text' },
    { code: 'LUA_LIMIT', when: 'the new text has more than Lua takes' },
  ],
  run(ctx, input) {
    const state = changeScript(ctx, input),
      warnings = warningsOfScript(state, input).map((warning) => ({ ...warning, refs: [] }));
    return { state, changed: SCRIPTS_CHANGED, warnings };
  },
});

export const removeFile = defineOp({
  name: 'remove_file',
  summary: 'Takes a script of the user out of the mission. Those that came with it stay.',
  input: fields({ name: NAME }),
  refuses: [REFUSALS.notFound],
  run: (ctx, { name }) => ({ state: removeScript(ctx, name), changed: SCRIPTS_CHANGED }),
});

export const reorderFiles = defineOp({
  name: 'reorder_files',
  summary: 'Changes the order in which the scripts of the user load. Those that wait for the libraries still come after.',
  input: fields({ names: { type: 'array', items: NAME } }),
  refuses: [REFUSALS.notFound, { code: 'BAD_VALUE', when: 'the list does not have each script once' }],
  run: (ctx, { names }) => ({ state: reorderScripts(ctx, names), changed: SCRIPTS_CHANGED }),
});

export const TRIGGER_OPS = [addTrigger, setTrigger, deleteTrigger, listTriggers, addFile, setFile, removeFile, reorderFiles];
