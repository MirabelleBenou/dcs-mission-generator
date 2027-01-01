/**
 * How things are said in French and in English. The sentences are in briefing_fr.json and briefing_en.json; here is what a sentence cannot
 * hold: numbers, hours, lists, and the « de » that becomes « d’ » or « du ».
 */

export const LANGUAGES = ['fr', 'en'];
const NBSP = '\u00a0';
const EIGHTH = 45;
/** What « de » loses its vowel before; « de Yabroud », but « d’Ypres ». */
const VOWEL = /^([aeiouàâäéèêëîïôöûü]|y[^aeiouy])/i;
const loaded = {};

/** The build embeds the two files in the page; in Node they are read from the repository, like the tables. */
function textsOf(lang) {
  const path = `src/export/briefing_${lang}.json`;
  loaded[lang] ??=
    globalThis.MG_DATA?.[path] ?? JSON.parse(globalThis.process.getBuiltinModule('node:fs').readFileSync(path, 'utf8'));
  return loaded[lang];
}

/** The sentence with its blanks filled. A blank without a value is a fault of ours, never « undefined » in a briefing. */
function fill(sentence, values, key) {
  return sentence.replace(/\{(\w+)\}/g, (_, name) => {
    const value = values[name];
    if (value === undefined || value === null || Number.isNaN(value)) throw new Error(`${key}: nothing for {${name}}`);
    return String(value);
  });
}

/** What must not be cut at the end of a line: a number and what it counts, and in French the signs that take a space before them. */
function typeset(text, lang) {
  const kept = text.replace(/(\d) (?=\S)/g, `$1${NBSP}`);
  return lang === 'fr' ? kept.replace(/ (?=[:;?!%])/g, NBSP) : kept;
}

const isPlural = { fr: (n) => n >= 2, en: (n) => n !== 1 };

/** Of a name, in French: « de Homs », « d’Alep », « du Caire », « des Milles ». */
function ofName(name) {
  if (/^Les? /.test(name)) return name.replace(/^Les /, 'des ').replace(/^Le /, 'du ');
  return VOWEL.test(name) ? `d’${name}` : `de ${name}`;
}

const atName = (name) => (/^Les? /.test(name) ? name.replace(/^Les /, 'aux ').replace(/^Le /, 'au ') : `à ${name}`);

/** A heliport of DCS has a code for a name, « H FRG 39 »: it is said to be one. */
const PAD = /^H( [A-Za-z]+)? [A-Z]{3} \d+$/;
const padded = (ways, french) => Object.fromEntries(Object.entries(ways).map(([way, say]) => [way, (name) => {
  if (!PAD.test(name ?? '')) return say(name);
  const before = french ? { of: 'de', from: 'de', at: 'à', to: 'à' } : { of: 'of', from: 'from', at: 'at', to: 'to' };
  return `${before[way]} ${french ? 'l’héliport' : 'the heliport'} ${name}`;
}]));

/**
 * @param {'fr' | 'en'} lang
 * @param {string | null} [about]  what the mission is about, for the sentences that are said another way then: `<key>.<about>`
 * @returns {object}  `say(key, values)` a sentence of `lines`, `text(…path)` any other text, and the ways to say a value
 */
export function wordsOf(lang, about = null) {
  if (!LANGUAGES.includes(lang)) throw new RangeError(`no briefing in ${lang}`);
  const texts = textsOf(lang),
    french = lang === 'fr';
  const number = (value, decimals = 0) => {
    const [whole, part] = Math.abs(value).toFixed(decimals).split('.'),
      grouped = whole.length > 3 ? whole.replace(/\B(?=(\d{3})+$)/g, french ? NBSP : ',') : whole;
    const sign = value < 0 && Number(value.toFixed(decimals)) !== 0 ? '-' : '';
    return sign + grouped + (part === undefined ? '' : (french ? ',' : '.') + part);
  };
  const text = (...path) => path.reduce((from, key) => (from && Object.hasOwn(from, key) ? from[key] : undefined), texts);

  return {
    lang,
    text,
    number,
    typeset: (line) => typeset(line, lang),

    say(key, values = {}) {
      const sentence = (about && text('lines', `${key}.${about}`)) ?? text('lines', key);
      if (sentence === undefined) throw new Error(`no sentence is called ${key}`);
      return fill(sentence, values, key);
    },
    /** A sentence about a thing: `things.<thing>.<form>`. */
    ofThing: (thing, form, values = {}) => fill(text('things', thing, form), values, `${thing}.${form}`),
    /** « 10 chars »: a number and the noun of `counted`. */
    count(what, n) {
      return `${number(n)} ${text('counted', what)[Number(isPlural[lang](n))]}`;
    },
    plural: (n) => (isPlural[lang](n) ? 'many' : 'one'),
    /** « a, b et c ». */
    list(items) {
      return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} ${text('and')} ${items.at(-1)}`;
    },

    /** Metres: « 400 m », « 2,5 km », « 53 km ». */
    distance(metres) {
      if (metres < 1000) return `${number(Math.round(metres / 10) * 10)} m`;
      const km = metres / 1000;
      return `${number(km, km < 9.95 && Math.round(km * 10) % 10 ? 1 : 0)} km`;
    },
    metres: (value) => `${number(value)} m`,
    /** Seconds after midnight, of any day: « 5 h 30 », « 5 h », « 05:30 ». */
    time(seconds) {
      const minutes = Math.round(seconds / 60) % 1440,
        [h, m] = [Math.floor(minutes / 60), String(minutes % 60).padStart(2, '0')];
      if (french) return m === '00' ? `${h} h` : `${h} h ${m}`;
      return `${String(h).padStart(2, '0')}:${m}`;
    },
    /** « 14 mai 1986 », « 1er juin 1985 », « 14 May 1986 ». */
    date(iso) {
      const [year, month, day] = iso.split('-').map(Number);
      return `${day}${french && day === 1 ? 'er' : ''} ${text('months')[month - 1]} ${year}`;
    },
    /** A heading as pilots say it, from 001 to 360. */
    heading: (deg) => String(((Math.round(deg) + 359) % 360) + 1).padStart(3, '0'),
    /** « au nord », « north ». */
    towards: (deg) => text('towards')[Math.round(deg / EIGHTH) % 8],
    // null is a base that has no name for us
    ...padded({
    of: (name) => (name === null ? text('aBase', 'of') : french ? ofName(name) : `of ${name}`),
    from: (name) => (name === null ? text('aBase', 'from') : french ? ofName(name) : `from ${name}`),
    at: (name) => (name === null ? text('aBase', 'at') : french ? atName(name) : `at ${name}`),
    to: (name) => (name === null ? text('aBase', 'to') : french ? atName(name) : `to ${name}`),
    }, french),
  };
}

/** A text without the halves of a character that a cut may have left: neither a file nor a picture takes them. */
export const wellFormed = (text) => String(text).replace(/\p{Surrogate}/gu, '');

/** « 05:30:00 », of whatever day. */
export function clockText(seconds) {
  const s = Math.round(seconds) % 86400;
  return [s / 3600, (s / 60) % 60, s % 60].map((n) => String(Math.floor(n)).padStart(2, '0')).join(':');
}

/** The words for what is told of a mission: where men are taken somewhere, nobody reads of an objective, but of the drop-off. */
export const wordsFor = ({ story }, lang) => wordsOf(lang, story?.genre === 'transport' ? 'drop' : null);
