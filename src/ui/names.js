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
export const fromPlace = name => {
  if (language() !== 'fr') return name;
  return /^H[éô]/.test(name) ? `d’${name}` : wordsOf('fr').of(name);          // a mute h: « d’Hélistation », « d’Hôpital »
};

/** The airfields that DCS names by a code: hospitals, helipads and radar sites, some with the country that holds them. */
const CODED = [
  [/^(?:HMed|H_med_orig_)(\d+)$/, 'hospital'],
  [/^H(?:C|I|S|L|T|Stad)(\d+)$/, 'heliport'],
  [/^H Med (FRG|GDR) (\d+)$/, 'hospital'],
  [/^H Radar (FRG|GDR) (\d+)$/, 'radar'],
  [/^H (FRG|GDR) (\d+)$/, 'heliport'],
];

/**
 * An airfield as it is read: « Hôpital 01 » with the name of DCS beside it (`code`), or its name alone when that reads as it is.
 * @returns {{ label: string, code?: string }}
 */
export function baseName(name) {
  for (const [pattern, what] of CODED) {
    const found = pattern.exec(name ?? '');
    if (!found) continue;
    const [country, number] = found.length > 2 ? [t(`base.country.${found[1]}`), found[2]] : ['', found[1]];
    return { label: [t(`base.name.${what}`), country, number].filter(Boolean).join(' '), code: name };
  }
  return { label: name };
}

/** The same where one text holds it all: « Hôpital 01 (H_med_orig_01) ». */
export function baseTitle(name) {
  const { label, code } = baseName(name);
  return code ? `${label} (${code})` : label;
}

/** An entry of a list of airfields: what is read, and the name of DCS in small beside it. */
export function baseOption(value, name) {
  const { label, code } = baseName(name);
  return { value, label, ...(code && { note: code }) };
}
