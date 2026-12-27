/** Words and numbers as the user reads them: the names of types and sides, distances, hours. */
import { loadTables, typeInfo } from '../core/tables.js';
import { wordsOf } from '../export/words.js';
import { hasText, language, t } from './i18n.js';
import { typeName } from './names.js';

/** The name of a type whose category is not known, as in a refusal. @param {string} type */
export function anyTypeName(type) {
  const tables = loadTables(), category = ['vehicle', 'static', 'plane', 'helicopter'].find(item => typeInfo(tables, item, type));
  return category ? typeName(tables, category, type) : type;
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

/** « 400 m », « 2,5 km », « 53 km ». @param {number} metres */
export const distanceText = metres => spoken().distance(metres);

/** A number as the language writes it. @param {number} value */
export const number = value => value.toLocaleString(language());

/** '05:40', from seconds since midnight. */
export function hourText(seconds) {
  const minutes = Math.floor(seconds / 60);
  return [Math.floor(minutes / 60) % 24, minutes % 60].map(part => String(part).padStart(2, '0')).join(':');
}

/** The text of the first of these keys that has one. */
export const firstText = (keys, params) => t(keys.find(hasText) ?? keys.at(-1), params);
