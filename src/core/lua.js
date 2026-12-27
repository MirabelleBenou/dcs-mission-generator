/**
 * Lua tables as DCS writes them, read into immutable trees that remember where each value sits in the original text.
 * Only data is read: a table of tables, strings, numbers and booleans. Nothing is ever run.
 *
 * @typedef {string | number | boolean} LuaScalar
 * @typedef {LuaTable | LuaScalar} LuaValue
 * @typedef {{ name: string, root: LuaTable, text: string }} LuaDoc
 */
import { Reader } from './lua-reader.js';
import { Refusal } from './refusal.js';

const MAX_DEPTH = 200; // Lua 5.1 itself stops at 200 nested tables
const SMALL = 12; // up to here, looking through the keys is faster than a Map
const RE_LINE_END = /[ \t]*(?:--(?!\[=*\[)[^\n]*|\r)?(?:\n|$)/y;
const RE_INTEGER_KEY = /^(?:0|-?[1-9]\d{0,14})$/;

/**
 * One table. `text`, `start` and `end` say where it was read; `origin` is the table as read that this one was made from.
 * A table that is neither read nor made from one that was has no text and no origin: it is written in the layout of the DCS editor.
 */
class LuaTable {
  constructor(keys, values, origin) {
    this.keys = keys;
    this.values = values;
    this.origin = origin;
    this.text = null;
    this.start = 0;
    this.end = 0;
    this.index = null;
  }
}

/** Is this value a table? */
export function isTable(value) {
  return value instanceof LuaTable;
}

/** Was this table read from a text, and never changed since? */
export function isAsRead(table) {
  return table.text !== null;
}

/** The table as it was read, for a table that was changed since; the table itself if it was not; null if it was never read. */
export function asRead(table) {
  return isAsRead(table) ? table : table.origin;
}

function positionOf(table, key) {
  const { keys } = table;
  if (typeof key === 'number' && keys[key - 1] === key) return key - 1;
  if (keys.length <= SMALL) return keys.indexOf(key);
  if (!table.index) table.index = new Map(keys.map((k, i) => [k, i]));
  return table.index.get(key) ?? -1;
}

// ---------------------------------------------------------------- reading

/**
 * Reads `mission = { … }`. Refused: TOO_LARGE, for more tables than `budget` has left.
 * @param {string} text
 * @param {{ tables: number }} [budget]  how many tables may still be read; what is read is taken from it
 * @returns {LuaDoc}
 */
export function parseLua(text, budget = { tables: Infinity }) {
  const reader = new Reader(text, text.charCodeAt(0) === 0xfeff ? 1 : 0),
    known = new Map();
  reader.next();
  const name = reader.word();
  if (!name) reader.fail('the name of a table is missing');
  reader.equals();
  if (reader.next() !== 123) reader.fail('a table is missing');
  const root = readTable(reader, known, 1, budget);
  while (reader.next() === 59) reader.at++;
  if (!Number.isNaN(reader.next())) reader.fail('something follows the table');
  return Object.freeze({ name, root, text });
}

function readTable(reader, known, depth, budget) {
  if (depth > MAX_DEPTH) reader.fail('too many tables one inside the other');
  if (--budget.tables < 0) throw new Refusal('TOO_LARGE', { detail: 'too many tables' });
  const table = new LuaTable([], [], null);
  table.text = reader.text;
  table.start = reader.at++;
  let nextIndex = 1;
  for (;;) {
    const first = reader.next();
    if (first === 125) break;
    const key = reader.key(first) ?? nextIndex++,
      c = reader.next();
    const value = c === 123 ? readTable(reader, known, depth + 1, budget) : reader.scalar(c);
    if (value !== undefined) addRead(table, shared(known, key), typeof value === 'string' ? shared(known, value) : value);
    if (!reader.separator() && reader.next() !== 125) reader.fail('a comma or a closing brace is missing');
  }
  table.end = ++reader.at;
  return table;
}

/** One copy of each short text: a mission says the same keys and types thousands of times, and equal copies compare faster. */
function shared(known, value) {
  if (typeof value !== 'string' || value.length > 40) return value;
  const first = known.get(value);
  if (first !== undefined) return first;
  known.set(value, value);
  return value;
}

/** As in Lua, the last of two entries with one key wins. */
function addRead(table, key, value) {
  const { keys, values } = table,
    at = keys.length;
  if (key === at + 1 && (at === 0 || keys[at - 1] === at)) {
    // the common case of a list in order: 1, 2, 3…
  } else {
    const same = positionOf(table, key);
    if (same >= 0) {
      values[same] = value;
      return;
    }
  }
  keys.push(key);
  values.push(value);
  if (table.index) table.index.set(key, at);
}

// ---------------------------------------------------------------- looking

/**
 * The value at the end of a path, or undefined if there is none. A number is an integer key, a string is a text key.
 * @param {LuaValue | undefined} table
 * @param {...LuaScalar} path
 * @returns {LuaValue | undefined}
 */
export function get(table, ...path) {
  let value = table;
  for (const key of path) {
    if (!isTable(value)) return undefined;
    value = value.values[positionOf(value, key)];
  }
  return value;
}

/** The keys of a table, in the order of the file. The array is the table's own: do not change it. */
export function keys(table) {
  return table.keys;
}

/** Calls `visit(value, key)` for each entry, in the order of the file. */
export function forEach(table, visit) {
  const { keys: ks, values } = table;
  for (let i = 0; i < ks.length; i++) visit(values[i], ks[i]);
}

/** The values of the number keys, in the order of the keys, holes left out: a Lua list as an array. No table gives an empty array. */
export function list(table) {
  if (!isTable(table)) return [];
  const { keys: ks, values } = table;
  if (ks.every((k, i) => k === i + 1)) return values.slice();
  return ks
    .map((k, i) => [k, values[i]])
    .filter(([k]) => typeof k === 'number')
    .sort((a, b) => a[0] - b[0])
    .map(([, v]) => v);
}

/** Do two values hold the same thing, whatever the order of their keys? */
export function sameValue(a, b) {
  if (a === b) return true;
  if (!isTable(a) || !isTable(b) || a.keys.length !== b.keys.length) return false;
  return a.keys.every((key, i) => sameValue(a.values[i], b.values[positionOf(b, key)]));
}

/**
 * A deep copy as plain JavaScript: a list 1..n becomes an array, any other table an object.
 * @param {LuaValue} node
 */
export function toJS(node) {
  if (!isTable(node)) return node;
  if (node.keys.length && node.keys.every((k, i) => k === i + 1)) return node.values.map(toJS);
  // fromEntries creates own properties, so a key named __proto__ stays a key
  return Object.fromEntries(node.keys.map((k, i) => [k, toJS(node.values[i])]));
}

// ---------------------------------------------------------------- changing: every function gives a new table and leaves the old one as it
// was

/**
 * A deep copy as a Lua value: an array becomes a table with keys 1..n, a whole number written as the key of an object becomes a number key,
 * null and undefined are left out. A table is taken as it is.
 * @returns {LuaValue}
 */
export function fromJS(value) {
  if (isTable(value) || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError(`${value} cannot be written in a mission`);
    return value;
  }
  if (typeof value !== 'object' || value === null) throw new TypeError(`${typeof value} cannot be written in a mission`);
  const entries = Array.isArray(value)
    ? value.map((v, i) => [i + 1, v])
    : Object.entries(value).map(([k, v]) => [RE_INTEGER_KEY.test(k) ? Number(k) : k, v]);
  const present = entries.filter(([, v]) => v !== null && v !== undefined);
  return new LuaTable(
    present.map(([k]) => k),
    present.map(([, v]) => fromJS(v)),
    null,
  );
}

function derive(table, ks, values) {
  return new LuaTable(ks, values, asRead(table));
}

function set(table, key, value) {
  const at = positionOf(table, key);
  if (at < 0) return derive(table, [...table.keys, key], [...table.values, value]);
  if (table.values[at] === value) return table;
  const values = table.values.slice();
  values[at] = value;
  return derive(table, table.keys, values);
}

/**
 * The table with `value` at the end of `path`; the tables that are missing on the way are made. Every table off the path is the same
 * object.
 * @param {LuaTable} table
 * @param {LuaScalar[]} path
 * @param {*} value  a Lua value, or plain JavaScript (see fromJS)
 */
export function setIn(table, path, value) {
  const [key, ...rest] = path;
  if (!rest.length) return set(table, key, fromJS(value));
  const inner = get(table, key);
  return set(table, key, setIn(isTable(inner) ? inner : fromJS({}), rest, value));
}

/** The table with the entry at the end of `path` taken away. */
export function removeIn(table, path) {
  const [key, ...rest] = path,
    at = positionOf(table, key);
  if (at < 0) return table;
  if (rest.length) return isTable(table.values[at]) ? set(table, key, removeIn(table.values[at], rest)) : table;
  return derive(
    table,
    table.keys.filter((k, i) => i !== at),
    table.values.filter((v, i) => i !== at),
  );
}

/** The table with several entries set at once; an undefined value takes the entry away. */
export function assign(table, changes) {
  return Object.entries(changes).reduce((t, [key, value]) => (value === undefined ? removeIn(t, [key]) : setIn(t, [key], value)), table);
}

/** The table with one more value, at the key after its highest number, and that key. */
export function append(table, value) {
  const key = table.keys.reduce((highest, k) => (typeof k === 'number' && k > highest ? k : highest), 0) + 1;
  return [derive(table, [...table.keys, key], [...table.values, fromJS(value)]), key];
}

/** The table with these values, and no other, at the keys 1..n. */
export function relist(table, values) {
  if (values.length === table.keys.length && table.keys.every((k, i) => k === i + 1 && table.values[i] === values[i])) return table;
  return derive(
    table,
    values.map((v, i) => i + 1),
    values.map(fromJS),
  );
}

/** The table with the keys 1..n, for the lists where DCS wants no hole. */
export function renumber(table) {
  return relist(table, list(table));
}

// ---------------------------------------------------------------- writing

/** The text of a whole document. What was not touched is copied from the text it was read from. */
export function serialize(doc) {
  const { name, root, text } = doc,
    from = asRead(root);
  if (from === root) return text;
  if (!from) return `${name} = \n${tableText(root, 0)} -- end of ${name}\n`;
  return text.slice(0, from.start) + tableText(root, 0) + text.slice(from.end);
}

/** A new document from plain JavaScript, as if it had just been read. */
export function newDoc(name, value) {
  return parseLua(serialize({ name, root: fromJS(value), text: '' }));
}

/** The text of a value between quotes, or as a number or a boolean. */
function scalarText(value) {
  if (typeof value === 'string') return quote(value);
  return Object.is(value, -0) ? '0' : String(value);
}

function quote(text) {
  const safe = text.replace(/[\\"\x00-\x1f\x7f]|[\udc80-\udcff]/g, (c, at) => {
    if (c === '\\' || c === '"') return '\\' + c;
    if (c === '\n') return '\\n';
    const code = c.charCodeAt(0);
    if (code >= 0xdc80 && isHighSurrogate(text.charCodeAt(at - 1))) return c;
    return '\\' + String(code & 0xff).padStart(3, '0');
  });
  return `"${safe}"`;
}

function isHighSurrogate(code) {
  return code >= 0xd800 && code <= 0xdbff;
}

function keyText(key) {
  return typeof key === 'string' ? `[${quote(key)}]` : `[${scalarText(key)}]`;
}

function tableText(table, depth) {
  if (isAsRead(table)) return table.text.slice(table.start, table.end);
  if (!table.keys.length) return '{}';
  const patched = table.origin?.keys.length ? patchedText(table, depth) : null;
  if (patched !== null) return patched;
  return `{\n${table.keys.map((key, i) => entryText(key, table.values[i], depth + 1)).join('')}${'\t'.repeat(depth)}}`;
}

/** One new entry, in the layout of the DCS editor. */
function entryText(key, value, depth) {
  const tabs = '\t'.repeat(depth),
    name = keyText(key);
  if (!isTable(value)) return `${tabs}${name} = ${scalarText(value)},\n`;
  if (!value.keys.length) return `${tabs}${name} = {},\n`;
  return `${tabs}${name} = \n${tabs}${tableText(value, depth)}, -- end of ${name}\n`;
}

/** The text of a table that was read and then changed: each entry that is still there keeps its own lines, comments included. */
function patchedText(table, depth) {
  const { origin } = table,
    { text } = origin,
    { head, pieces, tail } = layoutOf(origin);
  const out = [head];
  let place = 1; // the key that Lua would give to the next value written without one
  table.keys.forEach((key, i) => {
    const value = table.values[i],
      piece = pieces.get(key),
      before = piece && get(origin, key);
    const slipped = piece?.bare && key !== place;
    if (piece?.bare && !slipped) place++;
    if (!piece || slipped || (value !== before && !swaps(before, value))) {
      if (piece) out.push(text.slice(piece.from, piece.keyStart).replace(/[ \t]*$/, ''));
      if (!endsLine(out)) out.push('\n');
      out.push(entryText(key, value, depth + 1));
      return;
    }
    const own =
      value === before ? text.slice(piece.valueStart, piece.valueEnd) : isTable(value) ? tableText(value, depth + 1) : scalarText(value);
    const comma = piece.closed || i === table.keys.length - 1 ? '' : ',';
    out.push(text.slice(piece.from, piece.valueStart), own, comma, text.slice(piece.valueEnd, piece.to));
  });
  out.push(tail);
  return out.join('');
}

function endsLine(parts) {
  return parts.findLast((part) => part !== '').endsWith('\n');
}

/** Can the new value take the place of the old one inside the same lines? A table and an empty one are not laid out alike. */
function swaps(before, value) {
  return isTable(before) ? isTable(value) && before.keys.length > 0 && value.keys.length > 0 : !isTable(value);
}

const layouts = new WeakMap();

/**
 * Where the entries of a table lie in its text: every character belongs to the head, to one entry or to the tail.
 * Read again only for the tables that were changed, which are few: keeping it for all would double the memory of a mission.
 */
function layoutOf(table) {
  const known = layouts.get(table);
  if (known) return known;
  const { text, start, end } = table,
    reader = new Reader(text, start + 1);
  const inner = new Map(table.values.filter(isTable).map((t) => [t.start, t.end]));
  const pieces = new Map();
  let from = endOfLine(text, start + 1),
    nextIndex = 1;
  const head = text.slice(start, from);
  for (let c = reader.next(); c !== 125; c = reader.next()) {
    const keyStart = reader.at,
      said = reader.key(c),
      key = said ?? nextIndex++;
    c = reader.next();
    const valueStart = reader.at;
    if (c !== 123) reader.scalar(c);
    else reader.at = inner.get(valueStart) ?? readTable(reader, new Map(), 1, { tables: Infinity }).end;
    const valueEnd = reader.at,
      closed = reader.separator();
    const to = endOfLine(text, closed ? reader.at : valueEnd);
    pieces.set(key, { from, keyStart, valueStart, valueEnd, closed, to, bare: said === undefined });
    from = reader.at = to;
  }
  const layout = { head, pieces, tail: text.slice(from, end) };
  layouts.set(table, layout);
  return layout;
}

/** The start of the next line if only spaces and a comment are left on this one, else the same place. */
function endOfLine(text, at) {
  RE_LINE_END.lastIndex = at;
  return RE_LINE_END.test(text) ? RE_LINE_END.lastIndex : at;
}
