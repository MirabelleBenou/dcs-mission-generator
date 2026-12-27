/**
 * The sentences of a mission that was saved here. `readMeta` of the core gives back the part of the meta that it knows, and `triggers` is
 * not in it: until it is, whoever opens a mission calls this once. Nothing is taken on trust, `sentencesOf` compares each with the file.
 */
import { META_FILE } from '../meta.js';
import { newState, withMeta } from '../state.js';
import { unpack } from '../zip.js';

const MAX_META = 16 * 2 ** 20;

/**
 * The state that `openMiz` gave, with its sentences.
 * @param {import('../state.js').State} state
 * @returns {Promise<import('../state.js').State>}
 */
export async function withSavedSentences(state) {
  const entry = state.archive?.entries.get(META_FILE);
  if (!entry || state.meta.triggers) return state;
  const triggers = parse(new TextDecoder().decode(await unpack(entry, MAX_META)))?.triggers;
  if (!Array.isArray(triggers)) return state;
  const { meta } = withMeta(state, { triggers: Object.freeze(triggers) });
  return newState({ ...state, meta, archive: { ...state.archive, meta } }); // the file already says it: nothing to write again
}

function parse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
