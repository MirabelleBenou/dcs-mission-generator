/** What is searched in the lists of the page, and what is said when nothing answers. */
import { loadTables } from '../core/tables.js';
import { language, t } from './i18n.js';
import { typeName } from './names.js';
import { examplesIn, found, rank } from './search.js';

const APART = ' ; ';                           // one thing after another: a word never goes from one to the next
const TYPE_LISTS = [['vehicle', 'vehicles'], ['static', 'statics'], ['plane', 'aircraft'], ['ship', 'ships']];

/** The type of DCS that an option stands for: who knows its editor types it as it is there. */
function typeOf(value) {
  const tables = loadTables(), type = value.replace(/^(vehicle|static) /, '');
  return TYPE_LISTS.some(([, list]) => Object.hasOwn(tables[list].types, type)) ? type : '';
}

function isUnnamed(value) {
  const tables = loadTables(), type = typeOf(value);
  return Boolean(type) && !TYPE_LISTS.some(([, list]) => tables[list].types[type]?.name ?? tables[list].types[type]?.shown);
}

/** An option is found by what one reads, by the title above it, and by its type in DCS. */
export const optionText = ({ label, note, group, value }) => [label, note, group, typeOf(value)].filter(Boolean).join(APART);

/** What a type is: « Chars », « Dépôts », « Hélicoptères ». */
function familyOf(category, type) {
  const { vehicles, statics, ships } = loadTables();
  if (category === 'plane' || category === 'helicopter') return t(`family.${category}`);
  if (category === 'ship') return Object.hasOwn(ships.types, type) ? t(`family.${ships.types[type].family}`) : '';
  if (Object.hasOwn(vehicles.types, type)) return t(`family.${vehicles.types[type].family}`);
  return category === 'static' && Object.hasOwn(statics.types, type) ? t(`building.${statics.types[type].role}`) : '';
}

const typesIn = ({ units }) => [...new Set(units.map(({ type }) => type))];

/** A group of the mission is found by its name and by what is in it. @param {import('../core/views.js').GroupView} group */
export const groupText = ({ name, category, units }) => [name, ...typesIn({ units }).flatMap(type => (
  [typeName(loadTables(), category, type), familyOf(category, type), type]))].filter(Boolean).join(APART);

/** The groups that answer to a search, in their order. */
export const foundGroups = (query, groups) => found(query, groups, groupText, language());

/** What a search among groups can be: their names, what is in them, and what that is. */
export function wordsOfGroups(groups) {
  const types = groups.flatMap(group => typesIn(group).map(type => [group.category, type]));
  return [groups.map(({ name }) => name), types.map(([category, type]) => typeName(loadTables(), category, type)),
    types.map(([category, type]) => familyOf(category, type))];
}

/** « Rien de trouvé. Essaie par exemple… ». @param {string[][]} lists  what can be searched there: the examples come from each of them */
export function nothingFound(lists) {
  const examples = examplesIn(lists);
  return examples.length ? t('search.nothing', { examples: examples.map(name => t('search.example', { name })).join(', ') })
    : t('search.nothingAtAll');
}

/** Among options, one of the examples is the title of a group: a whole kind can be searched too. */
function noOption(options) {
  // a type that we have no name for is listed under that of DCS, which is no example of what to type
  const named = options.filter(({ value }) => !isUnnamed(String(value)));
  const labels = (named.length ? named : options).map(({ label }) => label);
  const groups = options.map(({ group }) => group).filter(Boolean), half = labels.length >> 1;
  return nothingFound(groups.length ? [labels.slice(0, half), groups, labels.slice(half)] : [labels]);
}

/** How the lists of the page and the places of the map are searched: for `searchBy` of rp_lists.js. */
export const pageSearch = { rank: (query, texts) => rank(query, texts, language()), textOf: optionText, noOption };
