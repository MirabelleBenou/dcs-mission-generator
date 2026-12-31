/** Words and numbers as the user reads them: the names of types and sides, numbers, hours; distances are in units.js. */
import { loadTables, typeInfo } from '../core/tables.js';
import { wordsOf } from '../export/words.js';
import { hasText, language, t } from './i18n.js';
import { typeName } from './names.js';

/** The name of a type whose category is not known, as in a refusal. @param {string} type */
export function anyTypeName(type) {
  const tables = loadTables(), category = ['vehicle', 'static', 'plane', 'helicopter', 'ship'].find(item => typeInfo(tables, item, type));
  return typeName(tables, category ?? 'vehicle', type);
}

/** What a flight is for, by the name of DCS: « Appui rapproché (CAS) ». @param {string | null} task */
export function taskName(task) {
  const key = `flight.task.${(task ?? 'Nothing').replaceAll(' ', '')}`;
  return hasText(key) ? t(key) : task;
}

/** 'Bleu', 'Rouge', 'Neutre'. */
export const sideName = side => t(`side.${side}`);

/** '4 × T-55, 1 × Ural-375': what a group is made of. @param {import('../core/views.js').GroupView} group */
export function composition({ units, category }) {
  const count = new Map(), tables = loadTables();
  for (const { type } of units) count.set(type, (count.get(type) ?? 0) + 1);
  return [...count].map(([type, n]) => `${n} × ${typeName(tables, category, type)}`).join(', ');
}

/** The numbers, the places and the days as the briefing says them. */
export const spoken = () => wordsOf(language());

/** « FLT-02 et FLT-03 ». @param {string[]} names */
export const listText = names => new Intl.ListFormat(language(), { type: 'conjunction' }).format(names);

/** A number as the language writes it. @param {number} value */
export const number = value => value.toLocaleString(language());

/** '05:40', from seconds since midnight: the nearest minute, as the briefing says it. */
export function hourText(seconds) {
  const minutes = Math.round(seconds / 60);
  return [Math.floor(minutes / 60) % 24, minutes % 60].map(part => String(part).padStart(2, '0')).join(':');
}

/** The text of the first of these keys that has one. */
export const firstText = (keys, params) => t(keys.find(hasText) ?? keys.at(-1), params);

/** A direction in three figures, « 070 ». @param {number} deg */
export const bearing = deg => String((Math.round(deg) % 360 + 360) % 360).padStart(3, '0');
/** A wind is said by where it comes from; the other sense stands beside. @param {number} fromDeg @returns {{ from: string, to: string }} */
export const bothWays = fromDeg => ({ from: bearing(fromDeg), to: bearing(fromDeg + 180) });

/** « depuis 1991 », « 1976–2015 »: the years of a type, `until` null while it still serves. */
export const yearsText = ({ from, until }) => (until ? `${from}–${until}` : t('years.since', { from }));
