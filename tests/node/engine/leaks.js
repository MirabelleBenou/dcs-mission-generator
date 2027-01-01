/**
 * What a file still tells of a mission: it is opened as a stranger would open it, every entry of it, and read as text. Nothing here knows
 * how a training is made: a place is two numbers side by side, a name is a word.
 */
import { loadTables } from '../../../src/core/tables.js';
import { groups, zones } from '../../../src/core/views.js';
import { mgrsOf } from '../../../src/export/projection.js';
import { readArchive, unpack } from '../../../src/core/zip.js';

const RE_NUMBER = /-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi;
/** Two numbers are one place when they are this close in the text; a coordinate is the same to the metre. */
const [SIDE_BY_SIDE, SAME_M] = [400, 1];
const MOST = 2 ** 28;

/** @param {Uint8Array} bytes of a .miz @returns {Promise<{ name: string, text: string }[]>} */
export async function textsOf(bytes) {
  const { entries, comment } = readArchive(bytes);
  const texts = await Promise.all(entries.map(async (entry) => (
    { name: entry.name, text: new TextDecoder('latin1').decode(await unpack(entry, MOST)) })));
  // the names of the entries are read too, and the comment of the archive
  const about = [...entries.map(({ name }) => name), new TextDecoder().decode(comment ?? new Uint8Array())];
  return [...texts, { name: 'archive', text: about.join('\n') }];
}

/** Every place that a mission holds, but where its spared flights start: units, ways, zones, targets, drawings, the notes of a draw. */
export function placesIn(state, { spared, stays = [] }) {
  const all = groups(state).filter((g) => !stays.includes(g.name));
  const isFlight = (g) => spared.includes(g.name);
  const ofGroup = (g) => (isFlight(g) ? g.route.slice(1).filter((p) => p.type !== 'land') : [g, ...g.units, ...g.route]);
  const { summary, order } = state.meta.generator;
  const noted = [];
  const visit = (value) => {
    if (!value || typeof value !== 'object') return;
    if (Number.isFinite(value.x) && Number.isFinite(value.y)) noted.push(value);
    Object.values(value).forEach(visit);
  };
  const { base, routes, package: team, ...rest } = summary; // where they start is theirs, and their ways are read above
  [rest, order.objective, state.meta.targets.filter((t) => t.source === 'generated'), state.meta.drawings].forEach(visit);
  const circles = zones(state).filter((z) => !stays.includes(z.name));
  // the bullseyes that DCS puts on this map are in every mission: one of them is a runway
  const known = Object.values(loadTables().theatres.theatres[state.theatre].bullseyes);
  const isKnown = (p) => Math.abs(p.x) + Math.abs(p.y) < 1 || known.some((b) => Math.hypot(b.x - p.x, b.y - p.y) < 2);
  return [...all.flatMap(ofGroup), ...circles, ...noted].filter((p) => !isKnown(p)).map(({ x, y }) => ({ x, y }));
}

/** The zone of a sentence is named after it, that of a target by its number: « An F10 radio command » is in many a mission. */
const USUAL = new Set(Object.values(loadTables().triggerRecipes.recipes).flatMap(({ title }) => Object.values(title)));

/** Every word of a mission that says which one it is. */
export function wordsIn(state, { spared, stays = [], more = [] }) {
  const { order, summary } = state.meta.generator;
  const drawn = groups(state).filter((g) => !spared.includes(g.name) && !stays.includes(g.name));
  const names = drawn.flatMap((g) => [g.name, g.meta?.site, ...g.units.map((u) => u.name)]);
  const isUsual = (name) => USUAL.has(name.replace(/-\d+$/, '')) || /^Target \d+$/.test(name);
  const circles = zones(state).map((z) => z.name).filter((name) => !stays.includes(name) && !isUsual(name));
  return [...new Set([...names, ...circles, order.seed, summary.meeting && `${summary.meeting.x}`, ...more])].filter(Boolean);
}

const isWord = (c) => c !== undefined && /[\p{L}\p{N}]/u.test(c);
function says(text, word) {
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) {
    if (!isWord(text[at - 1]) && !isWord(text[at + word.length])) return true;
  }
  return false;
}

/** The numbers of a text with where they are, the smallest first: a place is looked up among thousands of them. */
const numbersOf = (text) => [...text.matchAll(RE_NUMBER)].map((m) => ({ value: Number(m[0]), at: m.index }))
  .sort((a, b) => a.value - b.value);

function near(numbers, value) {
  let [low, high] = [0, numbers.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (numbers[middle].value < value - SAME_M) low = middle + 1; else high = middle;
  }
  const found = [];
  for (let i = low; i < numbers.length && numbers[i].value <= value + SAME_M; i++) found.push(numbers[i].at);
  return found;
}

/** Are two places of a text in one table? The x of a vehicle and the y of the next one are no place, in a column or a site of twenty. */
function areTogether(text, a, b) {
  let depth = 0;
  for (const c of text.slice(Math.min(a, b), Math.max(a, b))) {
    if (c === '{') depth++; else if (c === '}' && --depth < 0) return false;
  }
  return depth === 0;
}

/**
 * @param {{ name: string, text: string }[]} texts
 * @param {{ places: { x: number, y: number }[], words: string[], theatre?: string, squares?: number[] }} secrets squares: how many digits
 *   of the military grid to look for as well
 * @returns {string[]} one line for each thing that is still told
 */
export function toldIn(texts, { places, words, theatre = 'Syria', squares = [5, 4, 3] }) {
  const grids = places.flatMap((p) => squares.map((digits) => mgrsOf(theatre, p, digits)));
  return texts.flatMap(({ name, text }) => {
    const numbers = numbersOf(text), plain = text.replaceAll('\u00a0', ' ');
    const utf8 = new TextDecoder().decode(Uint8Array.from(text, (c) => c.charCodeAt(0))).replaceAll('\u00a0', ' ');
    const isThere = ({ x, y }) => {
      const across = near(numbers, y);
      const isOne = (at, other) => Math.abs(at - other) < SIDE_BY_SIDE && areTogether(text, at, other);
      return across.length > 0 && near(numbers, x).some((at) => across.some((other) => isOne(at, other)));
    };
    return [
      ...places.filter(isThere).map(({ x, y }) => `${name}: ${Math.round(x)}, ${Math.round(y)}`),
      ...words.filter((word) => says(plain, word) || says(utf8, word)).map((word) => `${name}: ${word}`),
      ...[...new Set(grids)].filter((grid) => plain.includes(grid)).map((grid) => `${name}: ${grid}`),
    ];
  });
}
