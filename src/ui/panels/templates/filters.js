/** Which templates the list shows. Pure: the tests run it in Node. */
import { asTemplate } from '../../../core/templates-own.js';
import { everyEnsemble } from '../../../engine/ensembles.js';
import { categoryOfPart, everyTemplate, findTemplate, inUse } from '../../../engine/templates.js';
import { language, t } from '../../i18n.js';
import { localName, typeName } from '../../names.js';
import { found } from '../../search.js';

export const FAMILIES = ['east', 'nato', 'own'];
/** Those of the year of the mission, or of a whole period. */
export const PERIODS = ['year', 'coldWar', 'modern'];

/** All that a template can be found by: its name, what it is for, the vehicles in it. */
function wordsIn(template, tables) {
  const types = typesIn(template, tables).flatMap(([type, category]) => [type, typeName(tables, category, type)]);
  return [nameOf(template), roleOf(template), ...types].filter(Boolean).join(' ; ');
}

const nameOf = ({ name }) => localName(name);
const roleOf = ({ role }) => (role ? t(`role.${role}`) : '');

/** « [type, category] », once each. One of our ensembles has those of the templates that it is made of. */
function typesIn({ layouts, pieces = [] }, tables) {
  const rows = layouts ? layouts.flatMap(({ units }) => units) : pieces.flatMap(({ template, units = [] }) => (
    template ? findTemplate(template, tables).layouts.flatMap(layout => layout.units) : units));
  return [...new Map(rows.map(unit => [unit[1], categoryOfPart(unit[5])]))];
}

/** What a search among templates can be: their names, their roles and their vehicles. */
export const wordsOfTemplates = (templates, tables) => [templates.map(nameOf), templates.map(roleOf),
  templates.flatMap(template => typesIn(template, tables).map(([type, category]) => typeName(tables, category, type)))];

/**
 * The templates and the ensembles of a family.
 * @param {'east'|'nato'|'own'} family @param {import('../../../core/templates-own.js').OwnTemplate[]} own  those of the user
 */
export const templatesOf = (family, tables, own) => (family === 'own' ? own.map(asTemplate)
  : [...everyTemplate(tables), ...everyEnsemble(tables)].filter(template => template.family === family));

/**
 * @param {Object[]} templates  from templatesOf
 * @param {{ period: 'year'|'coldWar'|'modern', year: number, role: string, text: string }} wanted  `role`: '' for any; every word of `text`
 *   must be found, as in search.js. The period says nothing of a template of the user
 */
export function filtered(templates, { period, year, role, text }, tables) {
  const inPeriod = template => template.own || (period === 'year' ? inUse(template, year) : template.periods.includes(period));
  const listed = templates.filter(template => inPeriod(template) && (!role || template.role === role));
  return found(text, listed, template => wordsIn(template, tables), language());
}

/** The roles of a list, once each, in the order of the list. */
export const rolesOf = templates => [...new Set(templates.map(({ role }) => role).filter(Boolean))];
