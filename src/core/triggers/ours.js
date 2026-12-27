/**
 * The sentences that are in the mission: `meta.triggers` says which, and with what values; `trigrules` and `trig` hold what they write.
 * A sentence stays ours as long as the mission says exactly what it says: changed in the DCS editor, it becomes a trigger like the others,
 * which is listed and kept.
 *
 * @typedef {import('./sentences.js').Sentence} Sentence
 */
import { asRead, assign, fromJS, get, list } from '../lua.js';
import { freeName, mission, nextIds, putZone, saveGroup, usedNames } from '../edit.js';
import { withMeta } from '../state.js';
import { groupById } from '../views.js';
import { indexOf, zoneTables } from '../walk.js';
import { citedIds } from '../references.js';
import { problemWith } from '../schema.js';
import { meaningOf } from './compile.js';
import { putRules, rulesOf } from './lists.js';
import { namedBy, schemaOfValues, zoneOfValues } from './recipes.js';
import { SCRIPTS, rulesOfSentence } from './sentences.js';
import { putText } from './texts.js';

const TEXT_USES = { text: 'ActionText', menuText: 'ActionRadioText' };
const RE_OUR_FLAG = /^MG_(\d{1,9})$/;
const ID = { type: 'integer', minimum: 1 };
const FILE = {
  type: 'object',
  properties: { name: { type: 'string' }, loadAt: { enum: ['start', 'afterLibraries'] } },
  required: ['name', 'loadAt'],
};
const FILES = { type: 'object', properties: { files: { type: 'array', items: FILE } }, required: ['files'] };
const SENTENCE = {
  type: 'object',
  properties: {
    id: ID,
    recipe: { type: 'string' },
    name: { type: 'string' },
    values: { type: 'object' },
    made: {
      type: 'object',
      properties: {
        keys: { type: 'object', additionalProperties: { type: 'string' } },
        zoneId: ID,
        targetZoneId: ID,
        unitIds: { type: 'array', items: ID, minItems: 1 },
        late: { type: 'boolean' },
      },
      required: ['keys'],
    },
  },
  required: ['id', 'recipe', 'name', 'values', 'made'],
};

const meanings = new WeakMap(),
  found = new WeakMap();

function meaningOfRule(catalog, rule) {
  if (!meanings.has(rule)) meanings.set(rule, meaningOf(catalog, rule));
  return meanings.get(rule);
}

/** What `meta.triggers` holds, less what we could not have written: the file may come from anywhere. */
function wellFormed({ triggerRecipes: { recipes } }, entries) {
  const isWhole = (entry) => {
    if (problemWith(SENTENCE, entry)) return false;
    if (entry.recipe === SCRIPTS) return !problemWith(FILES, entry.values);
    return Object.hasOwn(recipes, entry.recipe) && !problemWith(schemaOfValues(recipes[entry.recipe]), entry.values);
  };
  return Array.isArray(entries) ? entries.filter(isWhole) : [];
}

/**
 * The sentences that stand in the mission, each with the places of its triggers in the list.
 * @returns {ReadonlyArray<Sentence & { places: number[] }>}
 */
export function sentencesOf(state, tables) {
  const rules = get(mission(state), 'trigrules'),
    entries = state.meta.triggers;
  if (!entries || !rules) return [];
  const known = found.get(rules);
  if (known?.entries === entries) return known.sentences;
  const taken = new Set(),
    all = rulesOf(state).map((rule) => meaningOfRule(tables.triggerCatalog, rule));
  const sentences = wellFormed(tables, entries).flatMap((entry) => {
    const places = rulesOfSentence(entry).map(
      (rule) => 1 + all.findIndex((said, i) => !taken.has(i + 1) && said === meaningOf(tables.triggerCatalog, fromJS(rule))),
    );
    if (places.includes(0)) return [];
    places.forEach((place) => taken.add(place));
    return [Object.freeze({ ...entry, places })];
  });
  found.set(rules, { entries, sentences });
  return sentences;
}

/** A number that no sentence has, nor the flag of one that came back from the DCS editor as an ordinary trigger. */
export function nextSentenceId(state) {
  const flags = rulesOf(state)
    .flatMap((rule) => [...list(get(rule, 'rules')), ...list(get(rule, 'actions'))])
    .map((item) => Number(RE_OUR_FLAG.exec(get(item, 'flag'))?.[1] ?? 0));
  return 1 + Math.max(0, ...flags, ...(state.meta.triggers ?? []).map(({ id }) => id));
}

/**
 * The state with a sentence written, new or in the place of `old`, with its texts, its zone and the group that waits for it.
 * @param {{ tables: object }} ctx
 * @param {Sentence & { places?: number[] }} draft  `values` complete; `made` may hold what is known already
 * @param {(Sentence & { places: number[] }) | null} old
 * @returns {{ state: object, sentence: Sentence }}
 */
export function writeSentence({ tables }, state, { id, recipe, name, values, made }, old = null) {
  const [worded, keys] = putTexts(state, values, old?.made.keys ?? {});
  const [zoned, zoneId] = putCircle(worded, old?.made.zoneId, name, zoneOfValues(state, values));
  const parts = { keys: { ...made?.keys, ...keys }, ...(zoneId && { zoneId }), ...namedBy(state, values, recipe) },
    sentence = { id, recipe, name, values, made: parts };
  const next = putRules(zoned, tables.triggerCatalog, old?.places ?? [], rulesOfSentence(sentence));
  return holdGroup(old ? release(next, old) : next, sentence, old);
}

/** The state without a sentence, nor what was made for it. */
export function removeSentence({ tables }, state, sentence) {
  const { keys, zoneId } = sentence.made,
    [unworded] = putTexts(state, {}, keys),
    next = putRules(unworded, tables.triggerCatalog, sentence.places, []);
  const zone = zoneId && zoneTable(next, zoneId),
    cleared = zone && !citedIds(next).zone.has(zoneId) ? putZone(next, zone, null) : next;
  return withSentences(release(cleared, sentence), othersThan(state, sentence.id));
}

/** The state with these entries in `meta.triggers`. */
export function withSentences(state, entries) {
  return withMeta(state, { triggers: Object.freeze(entries) });
}

function othersThan(state, id) {
  return (state.meta.triggers ?? []).filter((entry) => entry.id !== id);
}

/** The state with the texts of a sentence, and their keys: a text that was there keeps its own, one that is empty has none. */
function putTexts(state, values, oldKeys) {
  let next = state;
  const keys = {};
  for (const [field, use] of Object.entries(TEXT_USES)) {
    const [changed, key] = putText(next, oldKeys[field], use, values[field]);
    next = changed;
    if (key) keys[field] = key;
  }
  return [next, keys];
}

function zoneTable(state, id) {
  return zoneTables(mission(state)).find((zone) => get(zone, 'zoneId') === id);
}

/** The state with the zone of a sentence, made or moved, and its id. */
function putCircle(state, zoneId, name, circle) {
  if (!circle) return [state, undefined];
  const old = zoneId && zoneTable(state, zoneId);
  if (old) return [putZone(state, old, assign(old, circle)), zoneId];
  const id = nextIds(state).zone,
    look = { type: 0, heading: 0, hidden: false, color: [1, 1, 1, 0.15], properties: {} };
  return [putZone(state, null, { zoneId: id, name: freeName(name, usedNames(state).zone), ...circle, ...look }), id];
}

/** Makes the group that a sentence calls wait. Each of our sentences that calls it remembers that it did not wait before them. */
function holdGroup(state, sentence, old) {
  const { spawnId } = sentence.values,
    others = othersThan(state, sentence.id),
    waits = !spawnId || groupById(state, spawnId).lateActivation;
  const ours = [...others, old ?? []].flat().some((entry) => entry.made.late && entry.values.spawnId === spawnId),
    late = !waits || (spawnId && ours);
  const done = Object.freeze({ ...sentence, made: Object.freeze({ ...sentence.made, ...(late && { late: true }) }) });
  const entries = [...others, done].sort((a, b) => a.id - b.id);
  return { state: withSentences(waits ? state : setLate(state, spawnId, true), entries), sentence: done };
}

/** Lets a group that waited for a sentence start with the mission again, unless another trigger still calls it. */
function release(state, { values: { spawnId }, made }) {
  return made.late && groupById(state, spawnId) && !isCalled(state, spawnId) ? setLate(state, spawnId, false) : state;
}

function isCalled(state, groupId) {
  return rulesOf(state).some((rule) =>
    list(get(rule, 'actions')).some((action) => get(action, 'predicate') === 'a_activate_group' && get(action, 'group') === groupId),
  );
}

function setLate(state, groupId, late) {
  const placement = indexOf(mission(state)).groups.get(groupId),
    { table } = placement;
  return saveGroup(state, placement, assign(table, { lateActivation: late || notLate(table) }));
}

/** How the file said that this group starts with the mission: often by saying nothing. */
function notLate(table) {
  const before = asRead(table);
  return before && get(before, 'lateActivation') === undefined ? undefined : false;
}
