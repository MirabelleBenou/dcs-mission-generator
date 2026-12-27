/**
 * The scripts that a mission carries. We never read what they do: we only look for the names they put between quotes, to warn before a name
 * goes away.
 */

const texts = new WeakMap(),
  quoted = new WeakMap();
const MAX_NAME = 200;

/** Is this entry of a .miz a script? */
export function isScript({ name }) {
  return /^l10n\/[^/]+\/.+\.lua$/i.test(name);
}

/** Remembers the text of a script for as long as its entry lives: unpacking takes a wait, and an operation cannot wait. */
export function keepScript(entry, text) {
  texts.set(entry, text);
}

/** The text of a script, or undefined for one that was never read. */
export function textOfScript(entry) {
  return texts.get(entry);
}

/** Does a script put this name between quotes? A name that is built piece by piece is not seen. */
export function scriptNames(entry, name) {
  if (!quoted.has(entry)) quoted.set(entry, quotedIn(texts.get(entry) ?? ''));
  return quoted.get(entry).has(name);
}

/** Every text between two quotes that follow each other on a line, whichever of the two opens. */
export function quotedIn(text) {
  const found = new Set();
  for (const quote of ['"', "'"]) {
    let from = text.indexOf(quote);
    while (from >= 0) {
      const to = text.indexOf(quote, from + 1);
      if (to >= 0 && to - from <= MAX_NAME) found.add(text.slice(from + 1, to));
      from = to;
    }
  }
  return found;
}
