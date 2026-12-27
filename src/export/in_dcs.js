/**
 * The briefing where DCS shows it: the situation, which every player reads, and the task of a side, which only that side reads. What is
 * told of the enemy goes with the task.
 */
import { createStore } from '../core/store.js';
import { briefing as textsOf } from '../core/views.js';
import { briefingOf } from './briefing.js';
import { pictureOf } from './picture.js';

const FOR_EVERYBODY = ['situation', 'weather'];
/** Where `meta.briefing` keeps what we wrote last: a file that still says it has no text of somebody else. */
const LAST_WRITTEN = 'dcs';

/** The font of DCS is not ours: its spaces are the plain ones. */
const plain = text => text.replace(/[\u00a0\u202f]/g, ' ');
const write = sections => sections.filter(({ lines }) => lines.length)
  .map(({ title, lines }) => plain([title.toUpperCase(), ...lines.map(({ text }) => text)].join('\n'))).join('\n\n');

/** @returns {{ situation: string, blueTask?: string, redTask?: string }} */
export function dcsTexts(state, { lang = 'fr', ...options } = {}) {
  const { picture } = pictureOf(state, options), { sections } = briefingOf(picture, lang, state.meta.briefing);
  const common = sections.filter(({ id }) => FOR_EVERYBODY.includes(id)), own = sections.filter(({ id }) => !FOR_EVERYBODY.includes(id));
  return { situation: write(common), [`${picture.side}Task`]: write(own) };
}

/**
 * The mission with its briefing written in it, for the file that is given: the open mission does not change.
 * @returns {{ ok: true, state: Object } | { ok: false, error: { code: string, params: Object } }}
 */
export function withDcsTexts(state, { tables, ...options }) {
  const texts = dcsTexts(state, options), store = createStore(state, { tables });
  const mark = { key: LAST_WRITTEN, text: texts.situation, from: '' };
  const done = store.run('apply_batch', { label: 'briefing', operations: [{ op: 'set_briefing', input: texts },
    { op: 'set_briefing_line', input: mark }] }, 'briefing');
  return done.ok ? { ok: true, state: store.state } : { ok: false, error: done.error };
}

/** What the file says of its own briefing: 'none', 'ours' for what we wrote last, 'theirs' for a text of somebody else. */
export function whoseTexts(state) {
  const { situation, blueTask, redTask } = textsOf(state);
  if (![situation, blueTask, redTask].some(text => text.trim())) return 'none';
  return situation === state.meta.briefing[LAST_WRITTEN]?.text ? 'ours' : 'theirs';
}
