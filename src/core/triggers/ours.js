/**
 * The sentences that are in the mission: the notes say which, and with what values; `trigrules` and `trig` hold what they write.
 * A sentence stays ours as long as the mission says exactly what it says: changed in the DCS editor, it becomes a trigger like the others,
 * which is listed and kept.
 *
 * @typedef {import('./sentences.js').Sentence} Sentence
 */
import { asRead, assign, fromJS, get, list } from '../lua.js';
import { asUntouched, freeName, mission, putZone, saveGroup, usedNames } from '../edit.js';
import { heldAt, linkedTo } from '../links.js';
import { stepBeside } from '../landing.js';
import { groupById } from '../views.js';
import { indexOf, zoneTables } from '../walk.js';
import { isCited } from '../references.js';
import { problemWith } from '../schema.js';
import { addZone } from '../ops/zones.js';
import { meaningOf } from './compile.js';
import { putRules, rulesOf } from './lists.js';
import { notesOf, withNotes } from './notes.js';
import { putArrivals, withoutArrivals } from './arrivals.js';
import { fromZoneOfValues, menOfValues, middleOf, namedBy, schemaOfValues, textsOf, zoneOfValues } from './recipes.js';
import { LOAD_AT, SCRIPTS, rulesOfSentence } from './sentences.js';
import { putText } from './texts.js';

const TEXT_USES = { menuText: 'ActionRadioText' },
  USUAL_USE = 'ActionText';
const RE_OUR_FLAG = /^MG_(\d{1,9})(?:_|$)/;
const ID = { type: 'integer', minimum: 1 };
const FILE = {
  type: 'object',
  properties: { name: { type: 'string' }, loadAt: { enum: LOAD_AT } },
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
        fromZoneId: ID,
        targetZoneId: ID,
        unitIds: { type: 'array', items: ID, minItems: 1 },
        groupIds: { type: 'array', items: ID, minItems: 1 },
        men: ID,
        beside: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } }, required: ['x', 'y'] },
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

/** A sentence that carries something names its zones, its units and a group for each that it carries. */
function isWhole({ recipe, values, made: { zoneId, fromZoneId, unitIds, groupIds, men } }) {
  if (recipe === 'loadDelivered') return Boolean(zoneId && unitIds);
  if (recipe === 'troopsArrived') return Boolean(zoneId && values.troops?.length);
  return recipe !== 'troopsCarried' || Boolean(zoneId && fromZoneId && unitIds && men && groupIds?.length === values.troops?.length);
}

/** The notes, less what we could not have written: the file may come from anywhere. */
function wellFormed({ triggerRecipes: { recipes } }, notes) {
  return notes.filter((note) => {
    if (problemWith(SENTENCE, note)) return false;
    if (note.recipe === SCRIPTS) return !problemWith(FILES, note.values);
    if (!isWhole(note)) return false;
    return Object.hasOwn(recipes, note.recipe) && !problemWith(schemaOfValues(recipes[note.recipe]), note.values);
  });
}

/**
 * The sentences that stand in the mission, each with the places of its triggers in the list.
 * @returns {ReadonlyArray<Sentence & { places: number[] }>}
 */
export function sentencesOf(state, tables) {
  const rules = get(mission(state), 'trigrules'),
    notes = notesOf(state);
  if (!notes.length || !rules) return [];
  const known = found.get(rules);
  if (known?.notes === notes) return known.sentences;
  const taken = new Set(),
    all = rulesOf(state).map((rule) => meaningOfRule(tables.triggerCatalog, rule));
  const placeOfRule = (rule) => {
    const meaning = meaningOf(tables.triggerCatalog, fromJS(rule));
    return 1 + all.findIndex((said, i) => said === meaning && !taken.has(i + 1));
  };
  const sentences = wellFormed(tables, notes).flatMap((note) => {
    const places = rulesOfSentence(note).map(placeOfRule);
    if (places.includes(0)) return [];
    places.forEach((place) => taken.add(place));
    return [Object.freeze({ ...note, places })];
  });
  found.set(rules, { notes, sentences });
  return sentences;
}

/** A number that no sentence has, nor the flag of one that came back from the DCS editor as an ordinary trigger. */
export function nextSentenceId(state, tables) {
  const flags = rulesOf(state)
    .flatMap((rule) => [...list(get(rule, 'rules')), ...list(get(rule, 'actions'))])
    .map((item) => Number(RE_OUR_FLAG.exec(get(item, 'flag'))?.[1] ?? 0));
  return 1 + Math.max(state.floor ?? 0, ...flags, ...wellFormed(tables, notesOf(state)).map(({ id }) => id));
}

/**
 * The state with a sentence written, new or in the place of `old`, with its texts, its zone and the group that waits for it.
 * @param {{ tables: object }} ctx
 * @param {Sentence & { places?: number[] }} draft  `values` complete; `made` may hold what is known already
 * @param {(Sentence & { places: number[] }) | null} old
 * @param {{ afresh?: boolean, moved?: number[] }} [how]  `afresh`: its zone goes back around what it names; otherwise it stays where the
 *   user put it, as long as the sentence names the same place; `moved`: the groups of its own that have gone where they should already
 * @returns {{ state: object, sentence: Sentence }}
 */
export function writeSentence(ctx, state, { id, recipe, name, values, made }, old = null, { afresh = false, moved } = {}) {
  const named = namedBy(state, values, recipe),
    // the keys of the scripts are those of their files: whoever loads them writes them
    texts = textsOf(ctx.tables, { recipe, values, made: named }),
    [worded, keys] = recipe === SCRIPTS ? [state, {}] : putTexts(state, texts, old?.made.keys);
  const stays = old && !afresh && !values.to && isSamePlace(middleOf(old.values), middleOf(values)),
    [zoned, zoneId] = putCircle(ctx, worded, { id: old?.made.zoneId, stays }, name, zoneOfValues(state, { recipe, values }));
  const isCarried = values.flightId && values.troops,
    beside = isCarried && !values.from && stepBeside(ctx, state, menOfValues(state, values), values.to, old?.made.beside),
    from = fromZoneOfValues(state, values, { beside: beside || undefined }),
    [ready, fromZoneId] = putCircle(ctx, zoned, { id: old?.made.fromZoneId }, name, from),
    { state: peopled, groupIds } = isCarried ? putArrivals(ctx, ready, values, old, from, moved) : { state: ready };
  const own = { ...(zoneId && { zoneId }), ...(fromZoneId && { fromZoneId }), ...(groupIds && { groupIds }), ...(beside && { beside }) },
    sentence = { id, recipe, name, values, made: { keys: { ...made?.keys, ...keys }, ...own, ...named } };
  const ruled = putRules(peopled, ctx.tables.triggerCatalog, old?.places ?? [], rulesOfSentence(sentence)),
    next = from ? ruled : withoutZone(ruled, old?.made.fromZoneId);
  return holdGroup(old ? release(next, old) : next, sentence, old);
}

/** The state without a sentence, nor what was made for it. */
export function removeSentence({ tables }, state, sentence) {
  const { keys, zoneId, fromZoneId, groupIds = [] } = sentence.made,
    [unworded] = sentence.recipe === SCRIPTS ? [state] : putTexts(state, {}, keys),
    unruled = putRules(unworded, tables.triggerCatalog, sentence.places, []);
  const cleared = [zoneId, fromZoneId].reduce(withoutZone, unruled);
  const left = groupIds.filter((id) => !isCited(cleared, 'group', id));
  return withNotes(release(withoutArrivals(cleared, left), sentence), othersThan(state, sentence.id));
}

/** The state without a zone that was made for a sentence, unless something else names it. */
function withoutZone(state, id) {
  const zone = id && zoneTable(state, id);
  return zone && !isCited(state, 'zone', id) ? putZone(state, zone, null) : state;
}

function othersThan(state, id) {
  return notesOf(state).filter((note) => note?.id !== id);
}

/** The state with the texts of a sentence, and their keys: a text that was there keeps its own, one that is empty has none. */
function putTexts(state, texts, oldKeys = {}) {
  let next = state;
  const keys = {};
  for (const field of new Set([...Object.keys(texts), ...Object.keys(oldKeys)])) {
    const [changed, key] = putText(next, oldKeys[field], TEXT_USES[field] ?? USUAL_USE, texts[field]);
    next = changed;
    if (key) keys[field] = key;
  }
  return [next, keys];
}

function zoneTable(state, id) {
  return zoneTables(mission(state)).find((zone) => get(zone, 'zoneId') === id);
}

const isSamePlace = (a, b) => a?.kind === b?.kind && a?.id === b?.id;

/** The state with the zone of a sentence, made or changed, and its id. `stays`: only its radius changes. */
function putCircle(ctx, state, { id: oldId, stays }, name, circle) {
  if (!circle) return [state, undefined];
  const { radiusM, carrier, x, y } = circle,
    old = oldId && zoneTable(state, oldId),
    place = carrier ? linkedTo(carrier, { x, y }) : heldAt({ x, y });
  if (old) return [putZone(state, old, assign(old, { ...(!stays && place), radius: radiusM })), oldId];
  const free = freeName(name, usedNames(state).zone);
  const { state: added, zoneId } = addZone.run({ ...ctx, state, terrain: null }, { name: free, shape: 'circle', pos: { x, y }, radiusM });
  const zone = zoneTable(added, zoneId);
  return [carrier ? putZone(added, zone, assign(zone, place)) : added, zoneId];
}

/** The zones that are those of our sentences. @returns {Set<number>} */
export const ownZones = (state, tables) =>
  new Set(sentencesOf(state, tables).flatMap(({ made }) => [made.zoneId, made.fromZoneId].filter(Boolean)));

/** The sentence that a group belongs to, or undefined: those that appear where men get off are not the user's. */
export const ownerOf = (state, tables, groupId) => sentencesOf(state, tables).find(({ made }) => made.groupIds?.includes(groupId));

/** Makes the group that a sentence calls wait. Each of our sentences that calls it remembers that it did not wait before them. */
function holdGroup(state, sentence, old) {
  const { spawnId } = sentence.values,
    others = othersThan(state, sentence.id),
    waits = !spawnId || groupById(state, spawnId).lateActivation;
  const ours = [...others, old].some((note) => note?.made?.late && note.values?.spawnId === spawnId),
    late = !waits || (spawnId && ours);
  const done = Object.freeze({ ...sentence, made: Object.freeze({ ...sentence.made, ...(late && { late: true }) }) });
  const held = waits ? state : setLate(state, spawnId, true),
    notes = old ? notesOf(state).map((note) => (note?.id === done.id ? done : note)) : [...others, done];
  return { state: withNotes(held, notes), sentence: done };
}

/** Is it a sentence that makes this group wait? A copy of it is called by nobody. @param {{ tables: object }} ctx */
export function waitsForSentence({ tables }, state, groupId) {
  return sentencesOf(state, tables).some(
    ({ values, made }) => (made.late && values.spawnId === groupId) || made.groupIds?.includes(groupId),
  );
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
    { table } = placement,
    saved = saveGroup(state, placement, assign(table, { lateActivation: late || notLate(table) }));
  // a group of a draw is still its own: the next draw takes it away, and gives the sentence another
  return groupById(state, groupId).meta?.source === 'generated' ? asUntouched(state, saved) : saved;
}

/** How the file said that this group starts with the mission: often by saying nothing. */
function notLate(table) {
  const before = asRead(table);
  return before && get(before, 'lateActivation') === undefined ? undefined : false;
}
