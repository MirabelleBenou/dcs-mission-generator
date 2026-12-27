/**
 * The texts that DCS keeps apart, in a file for each language: the mission then holds a key, and the dictionary the text of that key. All
 * briefings are written so. Before version 19 the names of the groups, of the units and of their points were too, and the DCS editor takes
 * a name written in full in such a mission for a key.
 */
import { get, isTable, keys, newDoc, setIn } from './lua.js';
import { withRoot } from './state.js';
import { memo } from './walk.js';

const KEY = 'DictKey_';
const RE_NUMBER = /_(\d{1,9})$/;
export const NAMES_IN_FULL = 19; // the version from which the names are in the mission itself

const isKey = (value) => typeof value === 'string' && value.startsWith(KEY);

/** The text that a value stands for, itself if it is not a key. */
export function translated(state, value) {
  if (!isKey(value)) return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  const text = get(state.docs.dictionary?.root, value);
  return text === undefined || isTable(text) ? value : String(text);
}

/** Texts and files share one count; the editor starts from `maxDictId`, which other tools forget to raise. */
function nextNumber(state) {
  const docs = [state.docs.dictionary, state.docs.mapResource].filter(Boolean);
  return Math.max(get(state.docs.mission.root, 'maxDictId') ?? 0, ...docs.map(({ root }) => highestNumber(root))) + 1;
}

const highestNumber = memo((root) => keys(root).reduce((top, key) => Math.max(top, Number(RE_NUMBER.exec(key)?.[1] ?? 0)), 0));

/**
 * The state with one more entry in the dictionary or in the list of the files, and its key.
 * @param {'dictionary' | 'mapResource'} doc
 * @param {string} stem  what comes before the number: `DictKey_ActionText`
 * @returns {[object, string]}
 */
export function addEntry(state, doc, stem, value) {
  const number = nextNumber(state),
    key = `${stem}_${number}`;
  const noted = withRoot(state, 'mission', setIn(state.docs.mission.root, ['maxDictId'], number));
  return [putEntry(noted, doc, key, value), key];
}

/** The state with an entry of the dictionary or of the list of the files changed; the file is made if there is none. */
export function putEntry(state, doc, key, value) {
  const ready = state.docs[doc] ? state : Object.freeze({ ...state, docs: Object.freeze({ ...state.docs, [doc]: newDoc(doc, {}) }) });
  return withRoot(ready, doc, setIn(ready.docs[doc].root, [key], value));
}

/** Are the names of this mission keys? */
export function inKeys({ docs: { mission, dictionary } }) {
  return Boolean(dictionary) && get(mission.root, 'version') < NAMES_IN_FULL;
}

/** Where the names of a group are, from its table, and how their keys begin. */
const NAMES = [
  { list: [], stem: 'DictKey_GroupName' },
  { list: ['units'], stem: 'DictKey_UnitName' },
  { list: ['route', 'points'], stem: 'DictKey_WptName' },
];
const GROUP_PATH = 7; // coalition, side, country, its place, category, group, its place

function stemOfPath(path) {
  if (path[0] !== 'coalition') return undefined;
  return NAMES.find(({ list }) => list[0] === (path.length > GROUP_PATH + 1 ? path[GROUP_PATH] : undefined))?.stem;
}

/** The state with a text of the mission changed: in the dictionary, if that is where it is, or where this mission has its names. */
export function setText(state, path, value) {
  const old = get(state.docs.mission.root, ...path),
    stem = stemOfPath(path);
  if (isKey(old) && get(state.docs.dictionary?.root, old) !== undefined) return putEntry(state, 'dictionary', old, value);
  const [worded, text] = stem && value && inKeys(state) ? addEntry(state, 'dictionary', stem, value) : [state, value];
  return withRoot(worded, 'mission', setIn(worded.docs.mission.root, path, text));
}

function placesOfNames(table) {
  return NAMES.flatMap(({ list, stem }) => {
    if (!list.length) return [{ path: ['name'], stem }];
    const inner = get(table, ...list);
    return isTable(inner) ? keys(inner).map((key) => ({ path: [...list, key, 'name'], stem })) : [];
  });
}

/**
 * The state and the table of a group, with its new names as keys where this mission has them so. `before` is the group as it was: what it
 * had in full stays in full.
 */
export function withNamesInKeys(state, table, before = null) {
  if (!inKeys(state)) return [state, table];
  const old = new Set(before ? placesOfNames(before).map(({ path }) => get(before, ...path)) : []);
  return placesOfNames(table).reduce(
    ([next, worded], { path, stem }) => {
      const name = get(worded, ...path);
      if (typeof name !== 'string' || !name || isKey(name) || old.has(name)) return [next, worded];
      const [added, key] = addEntry(next, 'dictionary', stem, name);
      return [added, setIn(worded, path, key)];
    },
    [state, table],
  );
}

/** The table of a group with its names in full: a copy that shared the keys would change its names with those of the first. */
export function withNamesInFull(state, table) {
  return placesOfNames(table).reduce((t, { path }) => {
    const name = get(t, ...path);
    return isKey(name) ? setIn(t, path, translated(state, name)) : t;
  }, table);
}
