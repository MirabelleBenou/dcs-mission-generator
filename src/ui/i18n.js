/** The texts shown to the user: src/i18n/fr.json and en.json, which have the same keys. */

let dictionary = {};
let language = 'fr';

/**
 * @param {'fr'|'en'} code
 * @param {Object<string, string>} texts  the dictionary of this language
 */
export function useLanguage(code, texts) {
  language = code;
  dictionary = texts;
}

/** 'fr' or 'en'. */
export const currentLanguage = () => language;

/** The dictionary of a language, from the tables embedded in the page. @param {string} code */
export const embeddedTexts = code => globalThis.MG_DATA[`src/i18n/${code}.json`];

/** Is there a text for this key? For keys that come from elsewhere, such as the code of a refusal. @param {string} key */
export const hasText = key => key in dictionary || `${key}.other` in dictionary;

/**
 * The text of a key. `{name}` stands for a parameter; a number is written as the language writes it.
 * With a parameter `n`, a key without a text of its own has two, `key.one` and `key.other`: the language says which one goes with n.
 * @param {string} key
 * @param {Object<string, string|number>} [params]
 * @returns {string}
 */
export function t(key, params = {}) {
  const text = dictionary[key] ?? dictionary[`${key}.${pluralForm(params.n)}`];
  if (text === undefined) {
    console.error(`no text for ${key} in ${language}`);
    return key;
  }
  return text.replace(/\{(\w+)\}/g, (whole, name) => (name in params ? written(params[name]) : whole));
}

const pluralForm = n => (typeof n === 'number' && new Intl.PluralRules(language).select(n) === 'one' ? 'one' : 'other');
const written = value => (typeof value === 'number' ? value.toLocaleString(language) : String(value));
