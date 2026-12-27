/**
 * From the bytes of a .miz to a state, and back. What was not touched goes back as it came, byte for byte; what was is read again and
 * compared
 * before it is given to anyone.
 */
import { parseLua, serialize, sameValue, get } from './lua.js';
import { LuaError } from './lua-reader.js';
import { decode, encode } from './encoding.js';
import { isLanguage, keepLanguage } from './languages.js';
import { STORED, packedEntry, readArchive, readZip, unpack, writeZip } from './zip.js';
import { NOTES_FILE } from './triggers/notes.js';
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
const MIB = 2 ** 20;
/**
 * The most that a mission may hold, once unpacked, for the page to stay alive. The biggest real one that we know has 13 MiB in 41 files,
 * and 38 000 tables.
 */
const MOST = { bytes: 512 * MIB, tables: 2e6 };
const PACK_FROM = 1024; // bytes: below, packing gains nothing
const NO_THEATRE = 'Caucasus'; // what the DCS editor takes when a mission does not say

/**
 * Opens a mission. Refused: NOT_A_MIZ, UNREADABLE_LUA (file, line), TOO_LARGE, and what `readArchive` and `unpack` refuse.
 * @param {Uint8Array} bytes
 * @returns {Promise<import('./state.js').State>}
 */
export async function openMiz(bytes) {
  const { entries, comment, doubles } = readArchive(bytes),
    byName = new Map(entries.map((entry) => [entry.name, entry]));
  if (!byName.has(DOC_FILES.mission)) throw new Refusal('NOT_A_MIZ', { missing: DOC_FILES.mission });
  const isRead = (entry) =>
      Object.values(DOC_FILES).includes(entry.name) || entry.name === META_FILE || isScript(entry) || isLanguage(entry),
    texts = await unpackAll(entries.filter(isRead));
  const docs = readDocs(texts),
    meta = texts.has(META_FILE) ? readMeta(decode(texts.get(META_FILE)).text, idsOf(docs.mission.root)) : emptyMeta(),
    ours = new Set([META_FILE, ...DOC_NAMES.filter((name) => docs[name]).map((name) => DOC_FILES[name])]);
  const files = entries.filter(({ name }) => !ours.has(name));
  files.filter(isScript).forEach((entry) => keepScript(entry, decode(texts.get(entry.name)).text));
  files.filter(isLanguage).forEach((entry) => keepLanguage(entry, texts.get(entry.name)));
  const archive = { bytes, names: entries.map(({ name }) => name), entries: byName, comment, doubles, docs, files, meta };
  return newState({ theatre: get(docs.mission.root, 'theatre') ?? NO_THEATRE, docs, files, meta, archive });
}

/**
 * The bytes of these entries, by name. The sizes are added up before anything is unpacked, and an entry cannot unpack to more than it
 * says.
 */
async function unpackAll(entries) {
  const total = entries.reduce((sum, { size }) => sum + size, 0);
  if (total > MOST.bytes) throw new Refusal('TOO_LARGE', { detail: `${total} bytes once unpacked` });
  return new Map(await Promise.all(entries.map(async (entry) => [entry.name, await unpack(entry, MOST.bytes)])));
}

/** The documents of the mission. One that is missing or empty is null; an empty one goes back into the file as it came. */
function readDocs(texts) {
  const budget = { tables: MOST.tables };
  return Object.fromEntries(
    DOC_NAMES.map((name) => {
      const file = DOC_FILES[name],
        { text, utf8 } = texts.has(file) ? decode(texts.get(file)) : { text: '' };
      if (name !== 'mission' && !text.trim()) return [name, null];
      const doc = parseDoc(text, file, budget);
      if (doc.name !== name) throw new Refusal('UNREADABLE_LUA', { file, line: 1, why: `the table is named ${doc.name}` });
      return [name, Object.freeze({ ...doc, ...(!utf8 && { foreign: true }) })];
    }),
  );
}

function parseDoc(text, file, budget) {
  try {
    return parseLua(text, budget);
  } catch (error) {
    if (error instanceof LuaError) throw new Refusal('UNREADABLE_LUA', { file, line: error.line, why: error.why });
    throw error;
  }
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
  const { archive, docs, files } = state,
    written = new Map();
  for (const entry of files) written.set(entry.name, await packedFile(state, entry));
  for (const name of DOC_NAMES) if (docs[name]) written.set(DOC_FILES[name], await docEntry(state, name));
  const meta = await metaEntryOf(state);
  if (meta) written.set(META_FILE, meta);
  if (archive && isAsOpened(archive, written)) return { bytes: archive.bytes.slice(), written };
  const old = (archive?.names ?? Object.values(DOC_FILES)).filter((name) => written.has(name));
  const names = [...old, ...[...written.keys()].filter((name) => !old.includes(name))];
  return {
    bytes: writeZip(
      names.map((name) => written.get(name)),
      archive?.comment,
    ),
    written,
  };
}

/** Is every file the one that came? Then the archive itself goes back, to the byte. */
function isAsOpened({ entries, doubles }, written) {
  return !doubles.length && written.size === entries.size && [...written].every(([name, entry]) => entry === entries.get(name));
}

/** A file that came with the mission as it is; one of ours packed, but for the notes that must be read without a wait. */
async function packedFile({ archive }, entry) {
  const came = archive?.entries.get(entry.name) === entry;
  return came || entry.method !== STORED || entry.size < PACK_FROM || entry.name === NOTES_FILE
    ? entry
    : packedEntry(entry.name, entry.packed);
}

async function docEntry({ docs, archive }, name) {
  const doc = docs[name];
  if (archive?.docs[name]?.root === doc.root) return archive.entries.get(DOC_FILES[name]);
  return packedEntry(DOC_FILES[name], encode(serialize(doc)));
}

async function metaEntryOf({ meta, archive }) {
  if (archive ? meta === archive.meta : meta === emptyMeta()) return archive?.entries.get(META_FILE);
  return packedEntry(META_FILE, encode(JSON.stringify(meta)));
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
  const bytes = await unpack(entry, Infinity),
    name = DOC_NAMES.find((n) => DOC_FILES[n] === entry.name);
  if (name && docs[name]) return sameValue(parseDoc(decode(bytes).text, entry.name).root, docs[name].root);
  if (entry.name === META_FILE) return decode(bytes).text === JSON.stringify(meta);
  return sameBytes(
    bytes,
    await unpack(
      files.find((file) => file.name === entry.name),
      Infinity,
    ),
  );
}

function sameBytes(a, b) {
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}
