/** Words and numbers as the user reads them: the names of types and sides, distances, hours. */
import { loadTables } from '../core/tables.js';
import { currentLanguage, hasText, t } from './i18n.js';

const TABLES_OF = { vehicle: ['vehicles'], static: ['statics', 'aircraft'], plane: ['aircraft'], helicopter: ['aircraft'] };

/**
 * The name of a type of unit: ours if the tables have one, otherwise the one of DCS.
 * @param {string} type
 * @param {string} [category]  of its group; without it, every table is looked at
 */
export function typeName(type, category) {
  const tables = loadTables();
  for (const table of TABLES_OF[category] ?? ['vehicles', 'statics', 'aircraft']) {
    const { types } = tables[table], name = Object.hasOwn(types, type) && types[type].name;
    if (name) return name[currentLanguage()] ?? name;
  }
  return type.replace(/^\./, '');
}

/** 'Bleu', 'Rouge', 'Neutre'. */
export const sideName = side => t(`side.${side}`);

/** '4 × T-55, 1 × Ural-375': what a group is made of. @param {import('../core/views.js').GroupView} group */
export function composition({ units, category }) {
  const count = new Map();
  for (const { type } of units) count.set(type, (count.get(type) ?? 0) + 1);
  return [...count].map(([type, n]) => `${n} × ${typeName(type, category)}`).join(', ');
}

/** A distance: to 10 m under a kilometre, to 100 m under 10 km, then whole kilometres. */
export function distanceText(metres) {
  if (metres < 1000) return `${Math.round(metres / 10) * 10} m`;
  const km = metres / 1000;
  return `${number(km < 10 ? Math.round(km * 10) / 10 : Math.round(km))} km`;
}

/** A number as the language writes it. @param {number} value */
export const number = value => value.toLocaleString(currentLanguage());

/** '05:40', from seconds since midnight. */
export function hourText(seconds) {
  const minutes = Math.floor(seconds / 60);
  return [Math.floor(minutes / 60) % 24, minutes % 60].map(part => String(part).padStart(2, '0')).join(':');
}

/** '12 mai 1986', from '1986-05-12'. */
export const dateText = date => new Date(`${date}T12:00:00Z`).toLocaleDateString(currentLanguage(),
  { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** The text of the first of these keys that has one. */
export const firstText = (keys, params) => t(keys.find(hasText) ?? keys.at(-1), params);
