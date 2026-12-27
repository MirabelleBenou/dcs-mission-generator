/**
 * The briefing where DCS shows it: the situation, which the players of both sides read, and the task of a side, which only that side reads.
 * The situation only says where, when and in what weather; whatever is about the objective goes with the task.
 */
import { createStore } from '../core/store.js';
import { briefing as textsOf, groups } from '../core/views.js';
import { FOR_EVERYBODY, briefingOf } from './briefing.js';
import { LEVELS, pictureOf } from './picture.js';
import { LANGUAGES } from './words.js';

const SIDES = ['blue', 'red'];
const TASKS = ['blueTask', 'redTask'];
/** What the DCS editor lets somebody change of a briefing. */
const TEXTS = ['situation', ...TASKS, 'title'];
/**
 * The notes that `meta.briefing` keeps beside the corrected lines: each text as we wrote it last (`dcs.situation`…), and what it was
 * written with (`dcs.intel`, `dcs.lang`, `dcs.side`).
 */
const NOTE = 'dcs.';

/** The font of DCS is not ours: its spaces are the plain ones. */
const plain = text => text.replace(/[\u00a0\u202f]/g, ' ');
const write = sections => sections.filter(({ lines }) => lines.length)
  .map(({ title, lines }) => plain([title.toUpperCase(), ...lines.map(({ text }) => text)].join('\n'))).join('\n\n');

/**
 * The side that the files are for has its task, and so has the other one when it has players.
 * @returns {{ situation: string, blueTask?: string, redTask?: string }}
 */
export function dcsTexts(state, { lang = 'fr', ...options } = {}) {
  const sectionsOf = picture => briefingOf(picture, lang, state.meta.briefing).sections, { picture } = pictureOf(state, options);
  const isCommon = ({ id }) => FOR_EVERYBODY.includes(id), task = sections => write(sections.filter(section => !isCommon(section)));
  const texts = { situation: write(sectionsOf(picture).filter(isCommon)), [`${picture.side}Task`]: task(sectionsOf(picture)) };
  const other = SIDES.find(side => side !== picture.side);
  if (!groups(state).some(({ side, players }) => side === other && players)) return texts;
  const theirs = pictureOf(state, { ...options, side: other, attackers: picture.side }).picture;
  return { ...texts, [`${other}Task`]: task(sectionsOf(theirs)) };
}

/**
 * The mission with its briefing written in it, for the file that is given: the open mission does not change. The task of a side that has
 * none here goes away if it is ours, and stays if somebody else wrote it.
 * @param {Object} state
 * @param {{ tables: Object, saidSide?: 'blue' | 'red' | null, lang?: 'fr' | 'en' } & import('./picture.js').PictureOptions} options
 *   `saidSide`: the side of the players, when the user has said it: the file remembers it
 * @returns {{ ok: true, state: Object } | { ok: false, error: { code: string, params: Object } }}
 */
export function withDcsTexts(state, { tables, saidSide = null, ...options }) {
  const { intel = 'known', lang = 'fr' } = options, now = textsOf(state), notes = notesOf(state);
  const old = TASKS.filter(task => now[task] && now[task] === notes[task]), texts = dcsTexts(state, options);
  const written = { ...Object.fromEntries(old.map(task => [task, ''])), ...texts };
  return withNotes(state, tables, { situation: null, blueTask: null, redTask: null, ...texts, title: now.title || null, intel, lang,
    side: saidSide }, [{ op: 'set_briefing', input: written }]);
}

/** The mission that remembers what the players are told, for a file that keeps the briefing of somebody else. */
export const withLevel = (state, { tables, intel }) => withNotes(state, tables, { intel });

/** Runs these operations, then writes the notes; a note that is null goes away. */
function withNotes(state, tables, notes, operations = []) {
  const store = createStore(state, { tables });
  const lines = Object.entries(notes).map(([name, text]) => ({ op: 'set_briefing_line', input: { key: NOTE + name, text } }));
  const done = store.run('apply_batch', { label: 'briefing', operations: [...operations, ...lines] }, 'briefing');
  return done.ok ? { ok: true, state: store.state } : { ok: false, error: done.error };
}

const notesOf = ({ meta: { briefing } }) => Object.fromEntries(Object.entries(briefing).filter(([key]) => key.startsWith(NOTE))
  .map(([key, { text }]) => [key.slice(NOTE.length), text]));

/**
 * What a file that was just opened says of its own briefing.
 * @typedef {Object} FileBriefing
 * @property {'none' | 'ours' | 'theirs'} whose  no text; ours, all of it, to the letter; or that of somebody else
 * @property {('situation' | 'blueTask' | 'redTask' | 'title')[]} changed  what is no longer as we wrote it; empty when we wrote nothing
 * @property {'known' | 'exact' | 'none' | null} intel  what the players are told of the enemy; null when the file does not say it
 * @property {'fr' | 'en' | null} lang
 * @property {'blue' | 'red' | null} side  that of the players, when the user had said it
 *
 * @returns {FileBriefing}
 */
export function fileBriefing(state) {
  const texts = textsOf(state), notes = notesOf(state), oneOf = (values, value) => (values.includes(value) ? value : null);
  const intel = oneOf(LEVELS, notes.intel), wrote = intel !== null && 'situation' in notes;
  const changed = wrote ? TEXTS.filter(name => texts[name] !== (notes[name] ?? '')) : [];
  const isEmpty = !['situation', ...TASKS].some(name => texts[name].trim());
  return { whose: isEmpty ? 'none' : wrote && !changed.length ? 'ours' : 'theirs', changed, intel, lang: oneOf(LANGUAGES, notes.lang),
    side: oneOf(SIDES, notes.side) };
}
