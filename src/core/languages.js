/**
 * The other languages of a mission: each has a dictionary of its own, that DCS reads before that of `DEFAULT`. The mission does not depend
 * on them, so one that cannot be read is no reason to refuse it.
 */
import { LuaError } from './lua-reader.js';
import { get, parseLua, serialize, setIn } from './lua.js';
import { decode, encode } from './encoding.js';
import { storedEntry } from './zip.js';

const RE_DICTIONARY = /^l10n\/(?!DEFAULT\/)([^/]+)\/dictionary$/;
const read = new WeakMap(); // by entry: unpacking takes a wait, and an operation cannot wait

/** Is this file of the mission the dictionary of another language? */
export const isLanguage = ({ name }) => RE_DICTIONARY.test(name);

/** Remembers what the dictionary of a language says, for as long as its entry lives. */
export function keepLanguage(entry, bytes) {
  const { text, utf8 } = decode(bytes);
  try {
    read.set(entry, { doc: parseLua(text), utf8 });
  } catch (error) {
    if (!(error instanceof LuaError)) throw error;
  }
}

/**
 * The state with a text of the dictionary changed in the other languages too, where it was the same as in `DEFAULT`: nobody had translated
 * it. `others` are the languages that say something else, or that we cannot read.
 * @returns {{ state: object, others: string[] }}
 */
export function followText(state, key, before, text) {
  const others = [];
  const files = state.files.map((entry) => {
    if (!isLanguage(entry)) return entry;
    const known = read.get(entry),
      said = known && get(known.doc.root, key),
      [, language] = RE_DICTIONARY.exec(entry.name);
    if (known && said === undefined) return entry; // DCS then shows that of DEFAULT
    if (!known?.utf8 || said !== before) {
      others.push(language);
      return entry;
    }
    const doc = Object.freeze({ ...known.doc, root: setIn(known.doc.root, [key], text) }),
      changed = storedEntry(entry.name, encode(serialize(doc)));
    read.set(changed, { doc, utf8: true });
    return changed;
  });
  const same = files.every((entry, i) => entry === state.files[i]);
  return { state: same ? state : Object.freeze({ ...state, files: Object.freeze(files) }), others };
}
