/**
 * What a search finds: one rule for every list of the page and for the places of the map. A word is found where a word of the text begins,
 * whatever its accents, capitals and hyphens; or by another name of the same thing (search_words.js); or by its sound, since a Russian name
 * is written in several ways. What is only inside a word, or a letter away, is offered when nothing else is found. Pure.
 */
import { EMPTY, WORDS } from './search_words.js';

const NOT_FOUND = Infinity;
/** The best first: what is typed in full or its other name, a beginning, what sounds like it, the middle of a word, one wrong letter. */
const RANK = { whole: 0, start: 1, sound: 2, inside: 3, near: 4 };
const LONGEST_NAME = 3;                        // words in the name of a thing, in search_words.js
const BEGUN_FROM = 3, SOUND_FROM = 5, NEAR_FROM = 6;   // letters: a shorter word is like too many others
const SHORT_NAME = 3;                          // « Tor » is a missile before it is the beginning of a Tornado
const KEPT_TEXTS = 6000;

// ---- a text, ready to be searched

/** They join two parts of one word: « SA-8 », « Mi-24 », « F/A-18 », « d’eau ». */
const JOINS = /[-\u2010-\u2015'’./_]/;
const kindOf = char => (/\p{L}/u.test(char) ? 'letter' : /\p{N}/u.test(char) ? 'digit' : '');
const plain = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('œ', 'oe').replaceAll('ß', 'ss');

/**
 * @typedef {Object} Searched
 * @property {string} flat          the letters and digits, without anything between them
 * @property {Set<number>} starts   where a part begins, or the whole ends: letters after digits make another part
 * @property {Set<number>} spaces   those that come after a space
 * @property {string[]} words       the parts made of letters
 */

/** @param {string} text @returns {Searched} */
function prepare(text) {
  const starts = new Set(), spaces = new Set(), words = [];
  let flat = '', last = '', isApart = false;
  for (const char of plain(text)) {
    const kind = kindOf(char);
    if (kind) {
      if (kind !== last) {
        starts.add(flat.length);
        if (isApart) spaces.add(flat.length);
        if (kind === 'letter') words.push('');
      }
      if (kind === 'letter') words[words.length - 1] += char;
      flat += char;
      isApart = false;
    } else if (!JOINS.test(char)) isApart = true;
    last = kind;
  }
  starts.add(flat.length);
  return { flat, starts, spaces, words };
}

const prepared = new Map();

/** The same lists are searched at each letter that is typed. */
function searched(text) {
  if (!prepared.has(text)) {
    if (prepared.size >= KEPT_TEXTS) prepared.clear();
    prepared.set(text, prepare(text));
  }
  return prepared.get(text);
}

const isAcross = (spaces, from, to) => [...spaces].some(space => space > from && space < to);

/** Is it somewhere in a word? */
function isWithin({ flat, spaces }, word) {
  for (let at = flat.indexOf(word); at >= 0; at = flat.indexOf(word, at + 1)) if (!isAcross(spaces, at, at + word.length)) return true;
  return false;
}

/**
 * Where a word begins a part of the text.
 * @returns {'whole' | 'start' | null}  `whole`: a part ends with it too, a plural counting for nothing
 */
function find({ flat, starts, spaces }, word, isName = false) {
  let best = null;
  for (let at = flat.indexOf(word); at >= 0; at = flat.indexOf(word, at + 1)) {
    if (!starts.has(at)) continue;
    const end = at + word.length;
    // « sam » is not in « sa missile », but « mi24 » is in « Mi 24 »
    if (!isName && !/\d/.test(word) && isAcross(spaces, at, end)) continue;
    if (starts.has(end) || (/[a-z]$/.test(word) && /[sx]/.test(flat[end] ?? '') && starts.has(end + 1))) return 'whole';
    best = 'start';
  }
  return best;
}

// ---- what sounds alike

/** Chtourm and Shturm, Koub and Kub, Akatsia and Akatsiya: a French, an English and a Russian ear agree on what is left. */
const SOUNDS = [[/chtch|shch|tch|sch|ch|sh/g, 'x'], [/ou|oo/g, 'u'], [/kh/g, 'h'], [/dj|dzh|zh/g, 'j'], [/qu|q|ck/g, 'k'], [/ph/g, 'f'],
  [/w/g, 'v'], [/y/g, 'i'], [/ii+/g, 'i'], [/(.)\1/g, '$1']];
export const soundOf = word => SOUNDS.reduce((sound, [from, to]) => sound.replace(from, to), word);

/** Is this the beginning of the other word, but for one letter that is wrong, missing, too many, or that changed places? */
export function isNear(typed, word) {
  let i = 0;
  while (i < typed.length && typed[i] === word[i]) i++;
  const goesOn = (from, to) => word.slice(to).startsWith(typed.slice(from));
  return goesOn(i + 1, i + 1) || goesOn(i, i + 1) || goesOn(i + 1, i)
    || (typed[i] === word[i + 1] && typed[i + 1] === word[i] && goesOn(i + 2, i + 2));
}

// ---- what is asked

const flatOf = text => prepare(text).flat;
const names = new Map();

/** The other names of what is typed: `[as it is typed, as it is written elsewhere]`. */
function namesIn(language) {
  if (!names.has(language)) {
    names.set(language, [...WORDS.both, ...WORDS[language]].map(line => (
      { typed: line.typed.map(name => wordsOf(name, language).join('')), found: line.found.map(flatOf) })));
  }
  return names.get(language);
}

const otherNames = (language, isSame) => namesIn(language).filter(({ typed }) => typed.some(isSame)).flatMap(({ found }) => found);

/** The words of a text, without those that name nothing, unless there is no other. */
function wordsOf(text, language) {
  const all = text.trim().split(/\s+/).map(flatOf).filter(Boolean), telling = all.filter(word => !EMPTY[language].includes(word));
  return telling.length ? telling : all;
}

/**
 * @typedef {{ word: string, others: string[], begun?: string[], almost?: string[] }} Asked  a word, or a name of several in one; `others`:
 *   how the thing is called elsewhere; `begun`, `almost`: the same for the names that it begins, or that are a letter away
 */

/** @param {string} query @param {'fr'|'en'} language @returns {Asked[]} */
function askedIn(query, language) {
  const words = wordsOf(query, language), asked = [];
  for (let i = 0; i < words.length;) {
    let taken = 0;
    for (let n = Math.min(LONGEST_NAME, words.length - i); n > 0 && !taken; n--) {
      const some = words.slice(i, i + n), name = some.join(''), single = singular(name);
      const others = otherNames(language, typed => typed === name || typed === single);
      if (!others.length && n > 1) continue;
      asked.push({ word: name, others });
      taken = n;
    }
    i += taken;
  }
  return asked;
}

const singular = word => (/[a-z]{3}[sx]$/.test(word) ? word.slice(0, -1) : word);

// ---- how well a text answers

function rankOf(text, { word, others }) {
  if (others.some(other => find(text, other, true) === 'whole')) return RANK.whole;
  const how = find(text, word, others.length > 0);
  // « SA-1 » is not SA-10; « chars » is « char », not « charge »
  if (how === 'whole' || (how && !/\d$/.test(word) && !(others.length && word.length <= SHORT_NAME))) return RANK[how];
  if (singular(word) !== word && find(text, singular(word)) === 'whole') return RANK.whole;
  if (others.length || word.length < SOUND_FROM || !/^[a-z]+$/.test(word)) return NOT_FOUND;
  return text.words.some(one => soundOf(one).startsWith(soundOf(word))) ? RANK.sound : NOT_FOUND;
}

/** When nothing begins with it: the middle of a word, or what a name that is not typed to its end already says. */
function isInside(text, asked, language) {
  const { word, others } = asked;
  if (others.length) return find(text, word, true) !== null;
  asked.begun ??= word.length < BEGUN_FROM ? [] : otherNames(language, typed => typed.startsWith(word));
  return isWithin(text, word) || asked.begun.some(other => find(text, other, true) === 'whole');
}

/** For a long word that nothing answers: one letter may be wrong, in it or in a name that we know. */
function isAlmost(text, asked, language) {
  const { word, others } = asked, sound = soundOf(word);
  if (others.length || !/^[a-z]+$/.test(word) || word.length < NEAR_FROM) return false;
  asked.almost ??= otherNames(language, typed => typed.length >= NEAR_FROM && typed.length <= word.length + 1 && isNear(word, typed));
  return text.words.some(one => one.length >= NEAR_FROM - 1
      && (isNear(word, one) || (sound.length >= SOUND_FROM && isNear(sound, soundOf(one)))))
    || asked.almost.some(other => find(text, other, true) === 'whole');
}

/**
 * How well each text answers to a search: 0 is the best, Infinity is not at all.
 * @param {string} query @param {string[]} texts @param {'fr'|'en'} language
 * @returns {number[]}
 */
export function rank(query, texts, language) {
  const all = texts.map(searched), ranks = texts.map(() => 0);
  for (const asked of askedIn(query, language)) {
    let some = all.map(text => rankOf(text, asked));
    const isFound = () => some.some(one => one < NOT_FOUND);
    if (!isFound()) some = all.map(text => (isInside(text, asked, language) ? RANK.inside : NOT_FOUND));
    if (!isFound()) some = all.map(text => (isAlmost(text, asked, language) ? RANK.near : NOT_FOUND));
    some.forEach((one, i) => { ranks[i] = Math.max(ranks[i], one); });
  }
  return ranks;
}

/** Those that answer, in their order. @template T @param {T[]} items @param {(item: T) => string} textOf @returns {T[]} */
export function found(query, items, textOf, language) {
  const ranks = query.trim() ? rank(query, items.map(textOf), language) : null;
  return ranks ? items.filter((_, i) => ranks[i] < NOT_FOUND) : items;
}

// ---- when nothing answers

const EXAMPLES = 3, SHORT = [12, 24];          // letters: the shortest names, or those that still hold in a sentence

/** So many things of a list, far from each other: « 9M120 Ataka » out of « 2 x 9M120 Ataka (AT-9 Spiral-2) - ATGM ». */
function someOf(texts, count) {
  const all = [...new Set(texts.map(text => text.replace(/^\d+ ?[x×] ?/, '').split(/,| \(| - | · |…/)[0].trim()).filter(Boolean))];
  const short = SHORT.map(most => all.filter(name => name.length <= most));
  const named = short.find(some => some.length >= count) ?? short.at(-1);
  const many = Math.min(count, named.length);
  return Array.from({ length: many }, (_, i) => named[Math.floor((i + 0.5) * named.length / many)]);
}

/** Three things that can be searched: from one list, or one from each. @param {string[][]} lists @returns {string[]} */
export const examplesIn = lists => [...new Set(lists.flatMap(texts => someOf(texts, Math.ceil(EXAMPLES / lists.length))))];
