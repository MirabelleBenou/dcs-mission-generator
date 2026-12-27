/** Which templates the list shows. Pure: the tests run it in Node. */
import { asTemplate } from '../../../core/templates-own.js';
import { inUse } from '../../../engine/templates.js';
import { t } from '../../i18n.js';
import { localName, typeName } from '../../names.js';

export const FAMILIES = ['east', 'nato', 'own'];
/** Those of the year of the mission, or of a whole period. */
export const PERIODS = ['year', 'coldWar', 'modern'];

const plain = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** All that a template can be found by: its name, what it is for, the vehicles in it. */
function wordsIn({ name, role, layouts }, tables) {
  const types = new Map(layouts.flatMap(({ units }) => units.map(unit => [unit[1], unit[5] === 'static' ? 'static' : 'vehicle'])));
  return plain([localName(name), role && t(`role.${role}`), ...[...types].flatMap(([type, category]) => (
    [type, typeName(tables, category, type)]))].filter(Boolean).join(' '));
}

/** @param {'east'|'nato'|'own'} family @param {import('../../../core/templates-own.js').OwnTemplate[]} own  those of the user */
export const templatesOf = (family, tables, own) => (family === 'own' ? own.map(asTemplate)
  : tables.templates.templates.filter(template => template.family === family));

/**
 * @param {Object[]} templates  from templatesOf
 * @param {{ period: 'year'|'coldWar'|'modern', year: number, role: string, text: string }} wanted  `role`: '' for any; every word of `text`
 *   must be found. The period says nothing of a template of the user
 */
export function filtered(templates, { period, year, role, text }, tables) {
  const words = plain(text).split(/\s+/).filter(Boolean);
  const inPeriod = template => template.own || (period === 'year' ? inUse(template, year) : template.periods.includes(period));
  return templates.filter(template => inPeriod(template) && (!role || template.role === role)
    && (!words.length || words.every(word => wordsIn(template, tables).includes(word))));
}

/** The roles of a list, once each, in the order of the list. */
export const rolesOf = templates => [...new Set(templates.map(({ role }) => role).filter(Boolean))];
