/** The triggers: the sentences of the assistant, the scripts of the user, and the list of all there is. */
import { Refusal } from '../refusal.js';
import { describeTrigger, missingIn } from '../triggers/describe.js';
import { problemsOf } from '../triggers/check.js';
import { rulesOf } from '../triggers/lists.js';
import { nextSentenceId, removeSentence, sentencesOf, writeSentence } from '../triggers/ours.js';
import { completeValues, recipeOf } from '../triggers/recipes.js';
import { SCRIPTS } from '../triggers/sentences.js';
import { LOAD_AT, addScript, removeScript, reorderScripts, scriptsOf, warningsOfScript } from '../triggers/user-scripts.js';
import { ID, NAME, REFUSALS, TEXT, defineOp, fields } from './define.js';

const VALUES = { type: 'object' }; // each recipe has its own schema, made from its row of the table
const ofValues = [
  { code: 'BAD_VALUE', when: 'a value is not what its blank takes; also MISSING_FIELD and UNKNOWN_FIELD' },
  REFUSALS.notFound,
  { code: 'NOT_FOR_CATEGORY', when: 'the blank does not take this kind of group; `allowed` says which' },
  { code: 'CANNOT_BE_SEEN', when: 'no condition of DCS sees this target destroyed: a runway, or a target without a zone' },
  { code: 'KEPT_AS_IS', when: 'the place is a zone that follows a unit' },
  { code: 'NOTHING_TO_DO', when: 'the sentence has no text and no points left: DCS takes such a trigger away' },
  { code: 'TRIGGERS_OUT_OF_STEP', when: 'the two lists of triggers of the file do not agree: nothing can be added without breaking one' },
];
const NOT_OURS = { code: 'NOT_OURS', when: 'the trigger comes from the file, or was changed in the DCS editor: it is kept as it is' };
const TRIGGER_RETURNS = {
  triggerId: 'the id of the sentence',
  values: 'its values, with nothing left out',
  traps: 'what to know, as codes',
};

/** One of our sentences by its id. Refused: NOT_OURS when the mission no longer says it, NOT_FOUND. */
function findSentence({ state, tables }, id) {
  const sentence = sentencesOf(state, tables).find((one) => one.id === id && one.recipe !== SCRIPTS);
  if (sentence) return sentence;
  throw new Refusal(state.meta.triggers?.some((entry) => entry.id === id) ? 'NOT_OURS' : 'NOT_FOUND', { kind: 'trigger', id });
}

function requireSomethingToDo({ recipe, values }) {
  if (recipe === 'groupDestroyed' && !values.text && !values.points) throw new Refusal('NOTHING_TO_DO', { recipe });
}

function write(ctx, draft, old) {
  requireSomethingToDo(draft);
  const { state, sentence } = writeSentence(ctx, ctx.state, draft, old),
    { id, recipe, values, made } = sentence;
  const same = old && JSON.stringify(sentence) === JSON.stringify(ctx.state.meta.triggers.find((entry) => entry.id === id));
  if (same && state.docs.mission.root === ctx.state.docs.mission.root) return { triggerId: id, values, traps: [] };
  const touched = [
    { kind: 'sentence', id },
    ...[...new Set([values.spawnId, old?.values.spawnId])].filter(Boolean).map((group) => ({ kind: 'group', id: group })),
    ...(made.zoneId ? [{ kind: 'zone', id: made.zoneId }] : []),
  ];
  return {
    state,
    changed: touched,
    warnings: problemsOf(state, sentence),
    triggerId: id,
    values,
    traps: recipeOf(ctx.tables, recipe).traps,
  };
}

export const addTrigger = defineOp({
  name: 'add_trigger',
  summary: 'Adds one of the twelve sentences, with its blanks filled in. It writes conditions and actions of the DCS editor, no script.',
  input: fields({ recipe: NAME, 'name?': NAME, values: VALUES }),
  refuses: [{ code: 'UNKNOWN_RECIPE', when: 'there is no such sentence; `allowed` gives them' }, ...ofValues],
  returns: TRIGGER_RETURNS,
  run(ctx, { recipe, name, values }) {
    const { title } = recipeOf(ctx.tables, recipe),
      complete = completeValues(ctx, recipe, values);
    return write(ctx, { id: nextSentenceId(ctx.state), recipe, name: name ?? title.en, values: complete }, null);
  },
});

export const setTrigger = defineOp({
  name: 'set_trigger',
  summary: 'Changes some blanks of a sentence; null empties one. Without any, writes it again: its zone goes back around what it names.',
  input: fields({ id: ID, 'name?': NAME, 'values?': VALUES }),
  refuses: [NOT_OURS, ...ofValues],
  returns: TRIGGER_RETURNS,
  run(ctx, { id, name, values = {} }) {
    const old = findSentence(ctx, id),
      given = Object.entries({ ...old.values, ...values }).filter(([, value]) => value !== null),
      complete = completeValues(ctx, old.recipe, Object.fromEntries(given));
    return write(ctx, { id, recipe: old.recipe, name: name ?? old.name, values: complete }, old);
  },
});

export const deleteTrigger = defineOp({
  name: 'delete_trigger',
  summary: 'Takes a sentence away, with its texts and its zone. The group that waited for it starts with the mission again.',
  input: fields({ id: ID }),
  refuses: [REFUSALS.notFound, NOT_OURS],
  run(ctx, { id }) {
    const old = findSentence(ctx, id),
      { spawnId } = old.values;
    const changed = [{ kind: 'sentence', id }, ...(spawnId ? [{ kind: 'group', id: spawnId }] : [])];
    return { state: removeSentence(ctx, ctx.state, old), changed };
  },
});

export const listTriggers = defineOp({
  name: 'list_triggers',
  kind: 'read',
  summary: 'Lists the sentences, the triggers of the file in plain words, and the scripts of the user in the order they load.',
  input: fields({}),
  returns: {
    sentences: '`{ id, recipe, name, values, places, traps, problems }`',
    fromFile: '`{ index, name, kind, event, conditions, actions, missing }`, kept as they are',
    scripts: '`{ name, loadAt, problems }`',
  },
  run({ state, tables }) {
    const ours = sentencesOf(state, tables),
      places = new Set(ours.flatMap((sentence) => sentence.places));
    const others = rulesOf(state)
      .map((rule, i) => i + 1)
      .filter((index) => !places.has(index));
    return {
      sentences: ours.filter(({ recipe }) => recipe !== SCRIPTS).map((sentence) => sentenceView(state, tables, sentence)),
      fromFile: others.map((index) => describeTrigger(state, index, tables)).map((view) => ({ ...view, missing: missingIn(view) })),
      scripts: scriptsOf(state, tables).map((script) => ({ ...script, problems: warningsOfScript(state, script) })),
    };
  },
});

function sentenceView(state, tables, sentence) {
  const { id, recipe, name, values, places } = sentence;
  return { id, recipe, name, values, places, traps: recipeOf(tables, recipe).traps, problems: problemsOf(state, sentence) };
}

const FILES_CHANGED = [{ kind: 'file', id: 0 }]; // the list of the scripts, as a whole

export const addFile = defineOp({
  name: 'add_file',
  kind: 'file',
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
    return { state, changed: FILES_CHANGED, warnings };
  },
});

export const removeFile = defineOp({
  name: 'remove_file',
  kind: 'file',
  summary: 'Takes a script of the user out of the mission. Those that came with it stay.',
  input: fields({ name: NAME }),
  refuses: [REFUSALS.notFound],
  run: (ctx, { name }) => ({ state: removeScript(ctx, name), changed: FILES_CHANGED }),
});

export const reorderFiles = defineOp({
  name: 'reorder_files',
  summary: 'Changes the order in which the scripts of the user load. Those that wait for the libraries still come after.',
  input: fields({ names: { type: 'array', items: NAME } }),
  refuses: [REFUSALS.notFound, { code: 'BAD_VALUE', when: 'the list does not have each script once' }],
  run: (ctx, { names }) => ({ state: reorderScripts(ctx, names), changed: FILES_CHANGED }),
});

export const TRIGGER_OPS = [addTrigger, setTrigger, deleteTrigger, listTriggers, addFile, removeFile, reorderFiles];
