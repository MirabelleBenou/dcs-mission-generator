/**
 * From the bytes of a .miz to a state, and back. What was not touched goes back as it came, byte for byte; what was is read again and
 * compared
 * before it is given to anyone.
 */
import { parseLua, serialize, sameValue, get } from './lua.js';
import { LuaError } from './lua-reader.js';
import { readZip, writeZip, unpack, packedEntry } from './zip.js';
import { newState } from './state.js';
import { META_FILE, emptyMeta, readMeta } from './meta.js';
import { keepScript, isScript } from './scripts.js';
import { idsOf } from './walk.js';
import { Refusal } from './refusal.js';

const DOC_FILES = {
  mission: 'mission',
  options: 'options',
  warehouses: 'warehouses',
  dictionary: 'l10n/DEFAULT/dictionary',
  mapResource: 'l10n/DEFAULT/mapResource',
};
const DOC_NAMES = Object.keys(DOC_FILES);
const MIB = 2 ** 20,
  MAX_DOC = 128 * MIB,
  MAX_META = 16 * MIB,
  MAX_SCRIPT = 32 * MIB;
const NO_THEATRE = 'Caucasus'; // what the DCS editor takes when a mission does not say

/**
 * Opens a mission. Refused: NOT_A_MIZ, UNREADABLE_LUA (file, line), and what `readZip` and `unpack` refuse.
 * @param {Uint8Array} bytes
 * @returns {Promise<import('./state.js').State>}
 */
export async function openMiz(bytes) {
  const entries = readZip(bytes),
    byName = new Map(entries.map((e) => [e.name, e]));
  if (!byName.has(DOC_FILES.mission)) throw new Refusal('NOT_A_MIZ', { missing: DOC_FILES.mission });
  const read = await Promise.all(DOC_NAMES.map((name) => readDoc(name, byName.get(DOC_FILES[name]))));
  const docs = Object.fromEntries(DOC_NAMES.map((name, i) => [name, read[i]]));
  const metaEntry = byName.get(META_FILE),
    known = new Set([...Object.values(DOC_FILES), META_FILE]);
  const files = entries.filter((e) => !known.has(e.name));
  await Promise.all(files.filter(isScript).map(async (e) => keepScript(e, decode(await unpack(e, MAX_SCRIPT)).text)));
  const meta = metaEntry ? readMeta(decode(await unpack(metaEntry, MAX_META)).text, idsOf(docs.mission.root)) : emptyMeta();
  const archive = { names: entries.map((e) => e.name), entries: byName, docs, meta };
  return newState({ theatre: get(docs.mission.root, 'theatre') ?? NO_THEATRE, docs, files, meta, archive });
}

async function readDoc(name, entry) {
  if (!entry) return null;
  const { text, encoding } = decode(await unpack(entry, MAX_DOC));
  const doc = parseDoc(text, entry.name);
  if (doc.name !== name) throw new Refusal('UNREADABLE_LUA', { file: entry.name, line: 1, why: `the table is named ${doc.name}` });
  return Object.freeze({ ...doc, encoding });
}

function parseDoc(text, file) {
  try {
    return parseLua(text);
  } catch (error) {
    if (error instanceof LuaError) throw new Refusal('UNREADABLE_LUA', { file, line: error.line, why: error.why });
    throw error;
  }
}

/** A file that is not UTF-8 is read one character per byte, so that it can be written back as it was. */
function decode(bytes) {
  try {
    return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes), encoding: 'utf-8' };
  } catch {
    let text = '';
    for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return { text, encoding: 'bytes' };
  }
}

function encode(text, encoding) {
  if (encoding !== 'bytes') return new TextEncoder().encode(text);
  if (/^[\x00-\xff]*$/.test(text)) return Uint8Array.from(text, (c) => c.charCodeAt(0));
  return Uint8Array.from([...text].flatMap((c) => (c.codePointAt(0) < 256 ? c.codePointAt(0) : [...new TextEncoder().encode(c)])));
}

/**
 * The bytes of a mission. Refused: REREAD_DIFFERS (file) if they do not read back as the state.
 * @param {import('./state.js').State} state
 * @returns {Promise<Uint8Array>}
 */
export async function saveMiz(state) {
  const { bytes, written } = await write(state);
  await compare(bytes, written, state);
  return bytes;
}

/**
 * The same bytes, not read again: for the copy that the page keeps while the user works, never for a file that leaves it.
 * @param {import('./state.js').State} state
 * @returns {Promise<Uint8Array>}
 */
export async function draftMiz(state) {
  return (await write(state)).bytes;
}

async function write(state) {
  const written = new Map(state.files.map((e) => [e.name, e]));
  for (const name of DOC_NAMES) if (state.docs[name]) written.set(DOC_FILES[name], await docEntry(state, name));
  const meta = await metaEntryOf(state);
  if (meta) written.set(META_FILE, meta);
  const old = (state.archive?.names ?? Object.values(DOC_FILES)).filter((name) => written.has(name));
  const names = [...old, ...[...written.keys()].filter((name) => !old.includes(name))];
  return { bytes: writeZip(names.map((name) => written.get(name))), written };
}

async function docEntry({ docs, archive }, name) {
  const doc = docs[name];
  if (archive?.docs[name]?.root === doc.root) return archive.entries.get(DOC_FILES[name]);
  return packedEntry(DOC_FILES[name], encode(serialize(doc), doc.encoding));
}

async function metaEntryOf({ meta, archive }) {
  if (archive ? meta === archive.meta : meta === emptyMeta()) return archive?.entries.get(META_FILE);
  return packedEntry(META_FILE, new TextEncoder().encode(JSON.stringify(meta)));
}

/** Reads the new file as a stranger would, and compares: the packed bytes of what was only carried over, the values of what was written. */
async function compare(bytes, written, state) {
  const entries = readZip(bytes),
    kept = new Set(state.archive?.entries.values());
  if (entries.length !== written.size) throw new Refusal('REREAD_DIFFERS', { file: '' });
  for (const entry of entries) {
    const source = written.get(entry.name);
    const same =
      source && (kept.has(source) ? sameBytes(entry.packed, source.packed) && entry.crc === source.crc : await readsBack(entry, state));
    if (!same) throw new Refusal('REREAD_DIFFERS', { file: entry.name });
  }
}

async function readsBack(entry, { docs, meta, files }) {
  const { text } = decode(await unpack(entry, Infinity)),
    name = DOC_NAMES.find((n) => DOC_FILES[n] === entry.name);
  if (name) return sameValue(parseDoc(text, entry.name).root, docs[name].root);
  if (entry.name === META_FILE) return text === JSON.stringify(meta);
  return sameBytes(entry.packed, files.find((e) => e.name === entry.name).packed);
}

function sameBytes(a, b) {
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}
