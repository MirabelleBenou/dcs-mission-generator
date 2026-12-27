/**
 * The texts and the files that triggers name. DCS keeps them apart: a trigger holds a key, `dictionary` gives the text of that key and
 * `mapResource` the name of the file, which sits next to them in the .miz.
 */
import { addEntry, putEntry } from '../dictionary.js';
import { get, removeIn } from '../lua.js';
import { withRoot } from '../state.js';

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
  return key ? [putEntry(state, 'dictionary', key, text), key] : addEntry(state, 'dictionary', `DictKey_${use}`, text);
}

/** The state with a file named by a new key, and that key. */
export function addFileKey(state, fileName) {
  return addEntry(state, 'mapResource', 'ResKey_Action', fileName);
}

/** The state without the key of a file. */
export function dropFileKey(state, key) {
  return drop(state, 'mapResource', key);
}

function drop(state, doc, key) {
  return state.docs[doc] ? withRoot(state, doc, removeIn(state.docs[doc].root, [key])) : state;
}
