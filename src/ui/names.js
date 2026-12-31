/** The names shown for what the tables and the map of DCS know, in the language of the page. */
import { typeInfo } from '../core/tables.js';
import { wordsOf } from '../export/words.js';
import { language, t } from './i18n.js';

/** What a table calls something: one name, or one for each language. */
export const localName = name => (name && typeof name === 'object' ? name[language()] : name);

/** The name of a type of vehicle, building or aircraft; that of DCS when we have none, without the marks of a program. */
export const typeName = (tables, category, type) => readName(typeInfo(tables, category, type)) ?? plain(type);

/** The name an entry of a table gives to be read: `shown` is that of an aircraft that no player flies. */
export const readName = info => localName(info?.name ?? info?.shown);

const plain = type => type.replace(/^\./, '').replaceAll('_', ' ').trim();

/** The short name of a weapon system: what is in brackets in the name of its launcher, such as SA-8. */
export function systemName(tables, type) {
  const name = typeName(tables, 'vehicle', type);
  return /\(([^)]+)\)$/.exec(name)?.[1] ?? name;
}

/** The name of a target of the map: the runway of an airfield, or what it is. @param {string} theatre  as in `state.theatre` */
export function targetName({ kind, airfieldId }, { theatres }, theatre) {
  const airfield = theatres.theatres[theatre]?.airports[airfieldId];
  return airfield ? t('target.runway.of', { ofName: wordsOf(language()).of(airfield) }) : t(`target.${kind}`);
}

/** A place after « partir », in French: « d’Al Qusayr », « du Caire »; the name alone in English, whose sentence says « from ». */
export const fromPlace = name => (language() === 'fr' ? wordsOf('fr').of(name) : name);
