/**
 * What the mission remembers of our sentences: which ones, with what values. It has a file of its own in the .miz, not packed, so that it
 * can be read without a wait. Nothing in it is taken on trust: `sentencesOf` compares each with what the mission really holds.
 */
import { storedEntry } from '../zip.js';

export const NOTES_FILE = 'mission_generator_triggers.json';
const STORED = 0;

const read = new WeakMap();

/** What was noted, as it is in the file: anything, if the file comes from somebody else. */
export function notesOf(state) {
  const entry = state.files.find(({ name }) => name === NOTES_FILE);
  if (!entry) return [];
  if (!read.has(entry)) read.set(entry, entry.method === STORED ? parse(new TextDecoder().decode(entry.packed)) : []);
  return read.get(entry);
}

/** The targets of the map that a sentence names, there or gone: their numbers are not given again. */
export const targetsNamed = (state) =>
  notesOf(state)
    .flatMap((note) => Object.values(note?.values ?? {}))
    .filter((value) => value?.kind === 'target' && Number.isSafeInteger(value.id))
    .map(({ id }) => id);

function parse(text) {
  try {
    const notes = JSON.parse(text);
    return Array.isArray(notes) ? notes : [];
  } catch {
    return [];
  }
}

/** The state with these notes, without the file when there are none; the same state when they say the same. */
export function withNotes(state, notes) {
  const text = JSON.stringify(notes);
  if (text === JSON.stringify(notesOf(state))) return state;
  const others = state.files.filter(({ name }) => name !== NOTES_FILE),
    file = notes.length ? [storedEntry(NOTES_FILE, new TextEncoder().encode(text))] : [];
  return Object.freeze({ ...state, files: Object.freeze([...others, ...file]) });
}
