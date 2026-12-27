/**
 * The texts and the files that triggers name. DCS keeps them apart: a trigger holds a key, `dictionary` gives the text of that key and
 * `mapResource` the name of the file, which sits next to them in the .miz.
 */
import { get, isTable, keys, newDoc, removeIn, setIn } from '../lua.js';
import { withRoot } from '../state.js';
import { mission } from '../edit.js';

const RE_NUMBER = /_(\d{1,9})$/;

/** Where a file that a key names sits in the .miz. */
export const RESOURCE_FOLDER = 'l10n/DEFAULT/';

/** The text of a key of the dictionary; a text that is not a key stands for itself, as in old missions. */
export function textOfKey(state, key) {
  return get(state.docs.dictionary?.root, key) ?? key;
}

/** The name of the file of a key, or undefined. */
export function fileOfKey(state, key) {
  return get(state.docs.mapResource?.root, key);
}

/**
 * The state with a text of the dictionary added (no `key`), changed or, when it is empty, taken away.
 * @param {string} use  what the text is for, as DCS says it in its keys: `ActionText`, `ActionRadioText`
 * @returns {[object, string | undefined]}  the state and the key of the text
 */
export function putText(state, key, use, text) {
  if (!text) return [key ? drop(state, 'dictionary', key) : state, undefined];
  return key ? [put(state, 'dictionary', key, text), key] : add(state, 'dictionary', `DictKey_${use}`, text);
}

/** The state with a file named by a new key, and that key. */
export function addFileKey(state, fileName) {
  return add(state, 'mapResource', 'ResKey_Action', fileName);
}

/** The state without the key of a file. */
export function dropFileKey(state, key) {
  return drop(state, 'mapResource', key);
}

function add(state, doc, stem, value) {
  const number = lastNumber(state) + 1,
    key = `${stem}_${number}`;
  return [withRoot(put(state, doc, key, value), 'mission', setIn(mission(state), ['maxDictId'], number)), key];
}

function put(state, doc, key, value) {
  const ready = state.docs[doc] ? state : withNewDoc(state, doc);
  return withRoot(ready, doc, setIn(ready.docs[doc].root, [key], value));
}

function drop(state, doc, key) {
  return state.docs[doc] ? withRoot(state, doc, removeIn(state.docs[doc].root, [key])) : state;
}

function withNewDoc(state, doc) {
  return Object.freeze({ ...state, docs: Object.freeze({ ...state.docs, [doc]: newDoc(doc, {}) }) });
}

/** Texts and files share one count; the editor starts from `maxDictId`, which other tools forget to raise. */
function lastNumber(state) {
  let last = get(mission(state), 'maxDictId') ?? 0;
  for (const doc of [state.docs.dictionary, state.docs.mapResource]) {
    for (const key of isTable(doc?.root) ? keys(doc.root) : []) last = Math.max(last, Number(RE_NUMBER.exec(key)?.[1] ?? 0));
  }
  return last;
}
