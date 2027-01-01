/** What a sentence has besides its blanks: numbers, and the words that the crews read as it goes. */
import { loadTables } from '../../../core/tables.js';
import { el } from '../../dom.js';
import { t } from '../../i18n.js';
import { note, section, tick } from '../../kit.js';
import { groupById, groups } from '../../../core/views.js';
import { isInfantry } from '../../../core/transport.js';
import { fullName, recipeOf } from './words.js';

const asides = ({ recipe }) => Object.entries(recipeOf(recipe).fields).filter(([, { aside, hidden }]) => aside && !hidden);

/**
 * @param {Object} sentence
 * @param {(field: string, blank: Object) => HTMLElement} fieldOf  the field of one of them
 * @returns {HTMLElement[]}
 */
export function settingsOf(sentence, fieldOf) {
  const all = asides(sentence), isText = ([, { type }]) => type === 'text', isPoint = ([, { type }]) => type === 'point';
  const numbers = all.filter(one => !isText(one) && !isPoint(one)), texts = all.filter(isText);
  return [
    numbers.length > 0 && el('div', { class: 'mg-two' }, ...numbers.map(([field, blank]) => fieldOf(field, blank))),
    texts.length > 0 && section({ id: 'trigger.texts', title: t('triggers.texts'), open: false, summary: String(texts.length),
      body: () => [note(t('triggers.texts.text')), ...texts.map(([field, blank]) => fieldOf(field, blank))] }),
  ].filter(Boolean);
}

/** The groups that a sentence may name together: one box each, those that it names first. None at all is a choice where it may be empty. */
export function groupTicks({ store: { state } }, { label, name, value = [], sentence, set, blank: { categories, optional } }) {
  const { flightId } = sentence.values, side = groupById(state, flightId)?.side ?? sentence.values.side, tables = loadTables();
  const own = new Set(sentence.groupIds), isOfSort = group => categories.includes(group.category)
    && (group.category !== 'vehicle' || isInfantry(tables, group));
  const all = groups(state).filter(group => value.includes(group.id)
    || (group.side === side && !group.lateActivation && !own.has(group.id) && isOfSort(group)));
  const named = ids => set(ids.length ? ids : null);
  const ordered = [...all].sort((a, b) => value.includes(b.id) - value.includes(a.id));
  return el('div', { class: 'mg-field mg-wide', role: 'group', 'aria-label': label }, el('span', { class: 'mg-label' }, label),
    ...ordered.map(group => tick({ label: group.category === 'vehicle'
      ? t('carry.squad', { name: fullName(group), n: group.units.length }) : fullName(group), name: `${name}.${group.id}`,
    value: value.includes(group.id), disabled: !optional && value.length === 1 && value.includes(group.id),
    onChange: on => { named(on ? [...value, group.id] : value.filter(id => id !== group.id)); } })));
}
