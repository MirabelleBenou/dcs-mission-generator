/**
 * The briefing where DCS shows it: the situation, which the players of both sides read, and the task of a side, which only that side reads.
 * The situation only says where, when and in what weather; whatever is about the objective goes with the task.
 */
import { createStore } from '../core/store.js';
import { briefing as textsOf, groups } from '../core/views.js';
import { FOR_EVERYBODY, readableBriefingOf } from './briefing.js';
import { mapPicture } from './map_picture.js';
import { LEVELS, pictureOf } from './picture.js';
import { LANGUAGES } from './words.js';

const SIDES = ['blue', 'red'];
const TASKS = ['blueTask', 'redTask'];
/** What the DCS editor lets somebody change of a briefing. */
const TEXTS = ['situation', ...TASKS, 'title'];
/**
 * The notes that `meta.briefing` keeps beside the corrected lines: each text as we wrote it last (`dcs.situation`…), and what it was
 * written with (`dcs.intel`, `dcs.lang`, `dcs.side`); and `dcs.map`, when its maps go with it.
 */
const NOTE = 'dcs.';

/** The font of DCS is not ours: its spaces are the plain ones. */
const plain = text => text.replace(/[\u00a0\u202f]/g, ' ');
const write = sections => sections
  .map(({ title, lines }) => plain([title.toUpperCase(), ...lines.map(({ text }) => text)].join('\n'))).join('\n\n');

/**
 * What to write the briefing of each side with: that of the files first, then the other one when it has players.
 * @param {import('./picture.js').PictureOptions} options
 * @returns {import('./picture.js').PictureOptions[]}
 */
function eachSide(state, options) {
  const { side } = pictureOf(state, options).picture, other = SIDES.find(one => one !== side);
  const isPlayed = groups(state).some(group => group.side === other && group.players);
  return [{ ...options, side }, ...(isPlayed ? [{ ...options, side: other, attackers: side }] : [])];
}

/** @returns {{ situation: string, blueTask?: string, redTask?: string }} */
export function dcsTexts(state, { lang = 'fr', ...options } = {}) {
  const isCommon = ({ id }) => FOR_EVERYBODY.includes(id);
  const sectionsOf = picture => readableBriefingOf(picture, lang, state.meta.briefing).sections;
  const told = eachSide(state, options).map(one => pictureOf(state, one).picture)
    .map(picture => ({ side: picture.side, sections: sectionsOf(picture) }));
  const tasks = told.map(({ side, sections }) => [`${side}Task`, write(sections.filter(section => !isCommon(section)))]);
  return { situation: write(told[0].sections.filter(isCommon)), ...Object.fromEntries(tasks) };
}

/** The correction that says that the maps go in the file: it is undone, and kept in the .miz, as the lines are. */
export const MAP_KEY = `${NOTE}map`;
export const wantsMaps = state => MAP_KEY in state.meta.briefing;

/**
 * The maps that the briefing of DCS shows, each drawn with what its side is told; null for a side that has none.
 * @param {{ lang?: 'fr' | 'en' } & import('./picture.js').PictureOptions} options
 * @returns {{ blue: string | null, red: string | null }}  as SVG
 */
export function dcsMaps(state, options) {
  const none = { blue: null, red: null };
  if (!wantsMaps(state)) return none;
  return { ...none, ...Object.fromEntries(eachSide(state, options).map(one => [one.side, mapPicture(state, one)])) };
}

/** The mission with these maps, as PNG in base64, among the pictures of its briefing. The answer is that of `withDcsTexts`. */
export function withMaps(state, { tables, maps }) {
  const store = createStore(state, { tables }), done = store.run('set_briefing_maps', maps);
  return done.ok ? { ok: true, state: store.state } : { ok: false, error: done.error };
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
 * @property {string | null} draw  the last draw of the generator that it holds, as `drawOf` says it
 *
 * @returns {FileBriefing}
 */
export function fileBriefing(state) {
  const texts = textsOf(state), notes = notesOf(state), oneOf = (values, value) => (values.includes(value) ? value : null);
  const intel = oneOf(LEVELS, notes.intel), wrote = intel !== null && 'situation' in notes;
  const changed = wrote ? TEXTS.filter(name => texts[name] !== (notes[name] ?? '')) : [];
  const isEmpty = !['situation', ...TASKS].some(name => texts[name].trim());
  return { whose: isEmpty ? 'none' : wrote && !changed.length ? 'ours' : 'theirs', changed, intel, lang: oneOf(LANGUAGES, notes.lang),
    side: oneOf(SIDES, notes.side), draw: drawOf(state) };
}

/** What tells a draw of the generator from another one, or null when it has put no mission here. */
export function drawOf({ meta: { generator } }) {
  return generator?.summary ? JSON.stringify([generator.order, generator.tries]) : null;
}
