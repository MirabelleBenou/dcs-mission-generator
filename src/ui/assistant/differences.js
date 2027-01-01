/**
 * What differs between two states of a mission, value by value, each under the thing that it belongs to. Nothing here trusts what an
 * operation says of itself: the two missions are read, and what this file does not know comes out all the same, under « mission ». With
 * it, the card says all that changes, and a proposal that is made again is known to be the same. No DOM, no words.
 *
 * @typedef {{ path: (string | number)[], from: *, to: * }} Leaf   `undefined` where there was nothing, or where nothing is left
 * @typedef {Object} Thing
 * @property {string} key         `group 12`: the same in both states
 * @property {string} kind        'group', 'zone', 'target', 'objective', 'sentence', 'rule', 'airbase', 'stock', 'countries', 'date',
 *   'weather', 'briefing', 'line', 'draw', 'file', 'lock' or 'mission'
 * @property {number | string} [id] @property {*} [was] @property {*} [is]   the thing in each state; undefined where it is not
 * @property {Leaf[]} leaves      every value that differs
 */
import { translated } from '../../core/dictionary.js';
import { get, isTable, keys, list, toJS } from '../../core/lua.js';
import { CATEGORIES, SIDES } from '../../core/state.js';
import { isLife } from '../../core/life.js';
import { loadTables } from '../../core/tables.js';
import { NOTES_FILE } from '../../core/triggers/notes.js';
import { sentencesOf } from '../../core/triggers/ours.js';
import { groupById, groups } from '../../core/views.js';
import { indexOf, zoneTables } from '../../core/walk.js';

/** Counters of the DCS editor, and what it last showed: nothing that anybody put there. */
const COUNTERS = ['currentKey', 'maxDictId'];
/** What goes together on the card, by the keys of DCS. */
const ON_THE_CARD = { sortie: 'briefing', descriptionText: 'briefing', descriptionBlueTask: 'briefing', descriptionRedTask: 'briefing',
  descriptionNeutralsTask: 'briefing', date: 'date', start_time: 'date', weather: 'weather', coalitions: 'countries' };
/** What the page notes of a group, where it comes from and whether a hand touched it, is neither for DCS nor for the user. */
const META_APART = ['life', 'groups', 'targets', 'objective', 'generator', 'briefing', 'format'];

/** @param {object} before @param {object} after @returns {Thing[]} */
export function differences(before, after) {
  if (before === after) return [];
  const texts = textsOf(before, after), leaves = (a, b, path = []) => leavesOf(a, b, path, texts, []);
  const roots = [before, after].map((state) => state.docs.mission.root);
  return [...withoutLife(before, after, groupsBetween(before, after, leaves)), ...zonesBetween(roots, leaves),
    ...sentencesBetween(before, after, leaves, texts),
    ...rootBetween(roots, leaves), ...warehousesBetween(before, after, leaves), ...otherDocs(before, after, leaves, texts),
    ...metaBetween(before, after), ...filesBetween(before, after)];
}

const thing = (kind, id, leaves, { was, is } = {}) => ({ key: id === undefined ? kind : `${kind} ${id}`, kind, id, was, is, leaves });
const filled = (things) => things.filter(({ leaves }) => leaves.length);

/** The values of the two states as they read: a key of the dictionary is the text that it stands for. */
function textsOf(before, after) {
  const isSame = before.docs.dictionary?.root === after.docs.dictionary?.root, used = new Set();
  const read = (state) => (value) => {
    if (typeof value !== 'string' || !value.startsWith('DictKey_')) return value;
    used.add(value);
    return translated(state, value);
  };
  return { isSame, used, was: read(before), is: read(after) };
}

function leavesOf(a, b, path, texts, found) {
  if (a === b && (texts.isSame || !isTable(a))) {
    if (!texts.isSame && texts.was(a) !== texts.is(b)) found.push({ path, from: texts.was(a), to: texts.is(b) });
    return found;
  }
  const [from, to] = [isTable(a) ? undefined : texts.was(a), isTable(b) ? undefined : texts.is(b)];
  if (from !== to) found.push({ path, from, to });
  const inside = new Set([a, b].filter(isTable).flatMap(keys));
  for (const key of inside) leavesOf(get(a, key), get(b, key), [...path, key], texts, found);
  return found;
}

/** Two lists of things, matched by their number: a file may have one twice, and then the second goes with the second. */
function pairs(was, is, idOf) {
  const all = new Map();
  [was, is].forEach((some, side) => {
    const seen = new Map();
    for (const one of some) {
      const id = idOf(one), nth = (seen.get(id) ?? 0) + 1, key = nth > 1 ? `${id}, ${nth}` : id;
      seen.set(id, nth);
      all.set(key, Object.assign(all.get(key) ?? [undefined, undefined], { [side]: one }));
    }
  });
  return [...all];
}

// ---- the groups

/** The life of the bases is one thing, whatever the number of its pieces; one that somebody changed is a group like another. */
function withoutLife(before, after, things) {
  const isPiece = ({ id, was, is }) => (!was || !is) && isLife(groupById(was ? before : after, id));
  const pieces = things.filter(isPiece), countOf = (state) => groups(state).filter(isLife).length;
  if (!pieces.length) return things;
  return [...things.filter((one) => !pieces.includes(one)), thing('life', undefined,
    [{ path: ['life'], from: countOf(before), to: countOf(after) }], { was: countOf(before), is: countOf(after) })];
}

function groupsBetween(before, after, leaves) {
  const [was, is] = [before, after].map((state) => indexOf(state.docs.mission.root).all);
  return filled(pairs(was, is, ({ id }) => id).map(([id, [a, b]]) => {
    const where = ['side', 'countryId', 'category'].filter((name) => a?.[name] !== b?.[name])
      .map((name) => ({ path: [name], from: a?.[name], to: b?.[name] }));
    const locks = [before, after].map((state) => state.meta.groups[id]?.locked ?? false);
    return thing('group', id, [...where, ...ofGroup(a?.table, b?.table, leaves),
      ...(locks[0] === locks[1] ? [] : [{ path: ['locked'], from: locks[0], to: locks[1] }])], { was: a, is: b });
  }));
}

/** The units go by their number too: one that goes away moves nobody. */
function ofGroup(a, b, leaves) {
  const inside = new Set([a, b].filter(isTable).flatMap(keys));
  return [...inside].flatMap((key) => (key === 'units'
    ? pairs(list(get(a, key)), list(get(b, key)), (unit) => get(unit, 'unitId')).flatMap(([id, [x, y]]) => leaves(x, y, [key, id]))
    : leaves(get(a, key), get(b, key), [key])));
}

const zonesBetween = (roots, leaves) => filled(pairs(...roots.map(zoneTables), (zone) => get(zone, 'zoneId'))
  .map(([id, [was, is]]) => thing('zone', id, leaves(was, is), { was, is })));

// ---- the triggers

/** Our sentences by their number; the other triggers by what they say, for they have no name and move up when one goes away. */
function sentencesBetween(before, after, leaves, texts) {
  const roots = [before, after].map((state) => state.docs.mission.root), [was, is] = roots.map((root) => list(get(root, 'trigrules')));
  const [ours, now] = [before, after].map((state) => sentencesOf(state, loadTables()));
  // the texts of a trigger are keys of the dictionary: what it says is read with them
  const said = (read) => (rule) => JSON.stringify(toJS(rule), (_, value) => read(value));
  was.forEach(said(texts.was));
  is.forEach(said(texts.is));
  const sentences = pairs(ours, now, ({ id }) => id).map(([id, [a, b]]) => {
    const [from, to] = [a, b].map((one) => one && JSON.stringify([one.recipe, one.name, one.values]));
    return thing('sentence', id, from === to ? [] : [{ path: ['values'], from, to }], { was: a, is: b });
  });
  const rulesOf = (rules, some) => {
    const own = new Set(some.flatMap(({ places }) => places));
    return rules.filter((_, i) => !own.has(i + 1));
  };
  const whole = (rule) => (was.includes(rule) ? said(texts.was) : said(texts.is))(rule);
  const others = pairs(rulesOf(was, ours), rulesOf(is, now), whole)
    .map(([text, [a, b]]) => thing('rule', text, a && b ? [] : [{ path: [], from: a && text, to: b && text }], { was: a, is: b }));
  const some = filled([...sentences, ...others]), isCompiled = was.length !== is.length || roots[0] === roots[1]
    || get(roots[0], 'trigrules') !== get(roots[1], 'trigrules');
  // the game runs a text of its own for each trigger: it only changes with them
  const trig = isCompiled ? [] : leaves(get(roots[0], 'trig'), get(roots[1], 'trig'), ['trig']);
  return [...some, ...filled([thing('mission', 'trig', trig)])];
}

// ---- the rest of the file

function rootBetween(roots, leaves) {
  const apart = ['coalition', 'trigrules', 'trig', 'triggers', ...COUNTERS], [a, b] = roots, byKind = new Map();
  const add = (kind, id, some) => byKind.set(`${kind} ${id}`, [kind, id, [...(byKind.get(`${kind} ${id}`)?.[2] ?? []), ...some]]);
  for (const key of new Set(roots.flatMap(keys))) {
    if (apart.includes(key)) continue;
    const kind = ON_THE_CARD[key];
    add(kind ?? 'mission', kind ? undefined : key, leaves(get(a, key), get(b, key), [key]));
  }
  const triggers = roots.map((root) => get(root, 'triggers')), others = new Set(triggers.filter(isTable).flatMap(keys));
  for (const key of others) if (key !== 'zones')
    add('mission', 'triggers', leaves(get(triggers[0], key), get(triggers[1], key), ['triggers', key]));
  for (const side of SIDES) add('mission', 'coalition', ofSide(...roots.map((root) => get(root, 'coalition', side)), side, leaves));
  return filled([...byKind.values()].map(([kind, id, some]) => thing(kind, id, some)));
}

/** What a side has besides its groups: its countries come and go with them. */
function ofSide(a, b, side, leaves) {
  const inside = new Set([a, b].filter(isTable).flatMap(keys)), path = ['coalition', side];
  return [...inside].flatMap((key) => {
    if (key !== 'country') return leaves(get(a, key), get(b, key), [...path, key]);
    return pairs(list(get(a, key)), list(get(b, key)), (country) => get(country, 'id')).flatMap(([id, [x, y]]) => (x && y
      ? [...new Set([x, y].flatMap(keys))].flatMap((name) => (CATEGORIES.includes(name)
        ? [...new Set([get(x, name), get(y, name)].filter(isTable).flatMap(keys))].filter((one) => one !== 'group')
          .flatMap((one) => leaves(get(x, name, one), get(y, name, one), [...path, key, id, name, one]))
        : leaves(get(x, name), get(y, name), [...path, key, id, name]))) : []));
  });
}

function warehousesBetween(before, after, leaves) {
  const [a, b] = [before, after].map((state) => state.docs.warehouses?.root);
  const some = (name, kind) => [...new Set([get(a, name), get(b, name)].filter(isTable).flatMap(keys))]
    .map((id) => thing(kind, id, leaves(get(a, name, id), get(b, name, id)), { was: get(a, name, id), is: get(b, name, id) }));
  const others = [...new Set([a, b].filter(isTable).flatMap(keys))].filter((key) => !['airports', 'warehouses'].includes(key))
    .flatMap((key) => leaves(get(a, key), get(b, key), ['warehouses', key]));
  return filled([...some('airports', 'airbase'), ...some('warehouses', 'stock'), thing('mission', 'warehouses', others)]);
}

/** The options, the files of the mission, and the texts that nothing in the mission reads. */
function otherDocs(before, after, leaves, { used }) {
  const [a, b] = [before, after].map(({ docs }) => docs), whole = ({ root } = {}) => root;
  const unread = a.dictionary?.root === b.dictionary?.root ? []
    : leaves(whole(a.dictionary), whole(b.dictionary), ['dictionary']).filter(({ path }) => !used.has(path[1]));
  return filled([thing('mission', 'options', leaves(whole(a.options), whole(b.options), ['options'])),
    thing('mission', 'mapResource', leaves(whole(a.mapResource), whole(b.mapResource), ['mapResource'])),
    thing('mission', 'texts', unread)]);
}

// ---- what the page notes

const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

function metaBetween({ meta: a }, { meta: b }) {
  const plain = (kind, id, was, is) => thing(kind, id, same(was, is) ? [] : [{ path: [], from: was, to: is }], { was, is });
  const targets = pairs(a.targets, b.targets, ({ id }) => id).map(([id, [was, is]]) => plain('target', id, was, is));
  const lines = [...new Set([...Object.keys(a.briefing ?? {}), ...Object.keys(b.briefing ?? {})])]
    .map((key) => plain('line', key, a.briefing?.[key], b.briefing?.[key]));
  const others = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((key) => !META_APART.includes(key))
    .map((key) => plain('mission', `notes ${key}`, a[key], b[key]));
  return filled([...targets, plain('objective', undefined, a.objective ?? undefined, b.objective ?? undefined),
    plain('draw', undefined, a.generator?.summary, b.generator?.summary), ...lines, ...others]);
}

/** The notes of our sentences are a file of ours: the sentences say what is in it. */
const filesBetween = (before, after) => (before.files === after.files ? [] : filled(pairs(before.files, after.files, ({ name }) => name)
  .filter(([name]) => name !== NOTES_FILE).map(([name, [was, is]]) => thing('file', name,
    was === is ? [] : [{ path: [], from: was && name, to: is && name }], { was, is }))));

// ---- the same thing done twice

const written = ({ path, from, to }) => JSON.stringify([path, from, to], (_, value) => (value === undefined ? null : value));

/** What a proposal does, thing by thing: two that are equal do the same. The summary of a draw is a note, and says nothing of it. */
export const effectOf = (before, after) => new Map(differences(before, after).filter(({ kind }) => kind !== 'draw')
  .map(({ key, leaves }) => [key, leaves.map(written).sort().join('\n')]));
