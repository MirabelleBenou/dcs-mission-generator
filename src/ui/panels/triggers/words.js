/** A sentence of the assistant as it reads: words, and between them the blanks, each with the word that stands in it now. */
import { atClock } from '../../../core/lift-hour.js';
import { loadTables } from '../../../core/tables.js';
import { groupById, groups, zones } from '../../../core/views.js';
import { language, t } from '../../i18n.js';
import { groupTitle, nameAfterTitle, objectiveOf, targetTitle } from '../../titles.js';
import { distanceText, heightText } from '../../units.js';
import { toMgrs } from '../../rp.js';
import { hourText, listText, number } from '../../words.js';

/** @typedef {{ text: string } | { field: string, text: string, missing?: boolean, isText?: boolean }} Part */

export const recipeOf = name => loadTables().triggerRecipes.recipes[name];
export const titleOfRecipe = name => recipeOf(name).title[language()];

const same = (a, b) => a?.kind === b?.kind && a?.id === b?.id;

/** « Section SA-8 (AD-02) »: a title that others have too, and what tells this one from them. @param {Object} group */
export function fullName(group, among) {
  const after = nameAfterTitle(group, among);
  return after ? `${groupTitle(group)} (${after})` : groupTitle(group);
}

/** « l’objectif », « Section SA-8 », « Section SA-8 (AD-02) » when there are two of them, « Pont »; null when it is gone. */
export function nameOf(state, ref) {
  if (same(objectiveOf(state)?.ref, ref)) return t('triggers.objective');
  if (ref.kind === 'group') {
    const group = groupById(state, ref.id), title = group && groupTitle(group);
    if (!group) return null;
    return groups(state).filter(one => groupTitle(one) === title).length < 2 ? title : fullName(group, { isOneOf: true });
  }
  if (ref.kind === 'spot') return ref.name;
  if (ref.kind === 'zone') return zones(state).find(({ id }) => id === ref.id)?.name ?? null;
  const target = state.meta.targets.find(({ id }) => id === ref.id);
  return target ? targetTitle(state, target) : null;
}

/** « 1 groupe », « 2 groupes ». */
const countText = ({ counts }, value) => {
  const [one, many] = counts[language()];
  return `${value}\u00a0${value < 2 ? one : many}`;
};

const minutes = seconds => number(Math.round(seconds / 6) / 10);

/** How each type of blank reads. What names a thing gives null when it is gone. */
const READ = {
  group: (state, id) => nameOf(state, { kind: 'group', id }),
  groups(state, ids) {
    const names = ids.map(id => nameOf(state, { kind: 'group', id }));
    return names.includes(null) ? null : listText(names);
  },
  point: (state, pos) => t('triggers.point', { place: toMgrs(pos) }),
  place: nameOf,
  target: nameOf,
  metres: (state, value, { shownIn }) => (shownIn === 'm' ? heightText : distanceText)(value),
  seconds: (state, value, { shownIn, said }) => (said ? hourText(atClock(state, value))
    : shownIn === 's' ? `${number(value)} s` : `${minutes(value)} min`),
  percent: (state, value, { bare }) => (bare ? number(value) : `${number(value)} %`),
  number: (state, value, blank) => (blank.counts ? countText(blank, value) : number(value)),
  text: (state, value) => t('triggers.quoted', { text: value }),
  choice: (state, value, { choices }) => choices[value][language()],
};

/** A number stays on the line of its unit. */
const MEASURES = ['metres', 'seconds', 'percent'];
const held = (text, { type }) => (MEASURES.includes(type) ? text.replaceAll(' ', '\u00a0') : text);

/**
 * What stands in a blank that is left empty: anybody of the side for a flight, unless another field that has no blank of its own says who;
 * nothing for a text.
 */
function emptyText(field, { fields }, values) {
  const said = choicesIn(fields, field).find(([name]) => values[name]);
  return (said ? said[1].choices[values[said[0]]] : fields[field].none)?.[language()] ?? t('triggers.nothing');
}

/** The fields that are chosen in the blank of another one: `[name, row]`. */
export const choicesIn = (fields, field) => Object.entries(fields).filter(([, row]) => row.in === field);

/**
 * @param {Object} state
 * @param {{ recipe: string, values: Object }} sentence
 * @returns {Part[]}
 */
export function partsOf(state, { recipe, values }) {
  const row = recipeOf(recipe), { more } = row;
  const said = wordsOf(row, values) + (values[more?.field] ? more[language()] : '');
  const parts = said.split(/(\{\w+\})/).filter(Boolean).map(part => {
    const field = /^\{(\w+)\}$/.exec(part)?.[1], blank = row.fields[field], value = values[field];
    if (!field) return { text: part };
    if (value === undefined) return { field, text: emptyText(field, row, values) };
    const text = READ[blank.type](state, value, blank);
    if (text === null) return { field, text: t('triggers.goneThing'), missing: true };
    return { field, text: held(text, blank), isText: blank.type === 'text' };
  });
  return smoothed(parts);
}

/** The words of a sentence, with those of the settings that are only said when they have a value, at the place of `{?field}`. */
const wordsOf = (row, values) => row[language()].replace(/\{\?(\w+)\}/g, (mark, field) => (
  values[field] === undefined ? '' : row.fields[field].said[language()]));

const VOWEL = /^[aeiouyàâäéèêëîïôöûüh]/i;

/** What goes wrong when words are put one beside the other: « de Escadron », a full stop after « … . », a small letter at the start. */
function smoothed(parts) {
  return parts.map((part, i) => {
    const [before, next] = [parts[i - 1], parts[i + 1]];
    if (i === 0) return { ...part, text: part.text[0].toUpperCase() + part.text.slice(1) };
    if (part.field) return part;
    if (part.text === '.' && before.isText && /[.!?…]\s*»?$|[.!?…]”$/.test(before.text)) return { text: '' };
    return language() === 'fr' && next?.field && VOWEL.test(next.text) ? { text: part.text.replace(/\bde $/, 'd’') } : part;
  });
}

/** The sentence as one text. */
export const textOf = (state, sentence) => partsOf(state, sentence).map(({ text }) => text).join('');
