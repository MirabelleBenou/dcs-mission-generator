/**
 * Missions with bytes that are not UTF-8. We cannot know which encoding they are in: letters with an accent, put there in UTF-8, would make
 * a file in two encodings, that no program reads right. Such a mission takes plain letters only.
 */
import { get, isTable, keys } from './lua.js';
import { Refusal } from './refusal.js';

const RE_BEYOND_ASCII = /[^\x00-\x7f]/;

/** The texts of an input that are not plain letters. */
function beyondAscii(value) {
  if (typeof value === 'string') return RE_BEYOND_ASCII.test(value) ? [value] : [];
  return typeof value === 'object' && value !== null ? Object.values(value).flatMap(beyondAscii) : [];
}

/** Every text that `after` has and `before` has not at the same place. Tables that are the same are not read. */
function* newTexts(before, after) {
  for (const key of keys(after)) {
    const value = get(after, key),
      old = isTable(before) ? get(before, key) : undefined;
    if (isTable(value) && value !== old) yield* newTexts(old, value);
    else if (typeof value === 'string' && value !== old) yield value;
  }
}

/** Refuses what an operation wrote in a document that is not UTF-8, if it is more than plain letters: NOT_UTF8 (doc, text). */
export function requireWritable(before, after, input) {
  const foreign = Object.keys(after.docs).filter((name) => after.docs[name]?.foreign && after.docs[name].root !== before.docs[name]?.root);
  if (!foreign.length) return;
  const said = beyondAscii(input);
  for (const doc of said.length ? foreign : []) {
    for (const text of newTexts(before.docs[doc].root, after.docs[doc].root)) {
      const wrong = said.find((one) => text.includes(one));
      if (wrong) throw new Refusal('NOT_UTF8', { doc, text: wrong });
    }
  }
}
