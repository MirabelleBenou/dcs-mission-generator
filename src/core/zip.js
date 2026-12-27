/**
 * Reading and writing the zip file that a .miz is. An entry that nobody touches keeps its packed bytes: it goes from one file to the other
 * as it is.
 *
 * @typedef {{ name: string, nameBytes: Uint8Array, method: number, flags: number, time: number, date: number, crc: number, size: number,
 *   attributes: number, packed: Uint8Array }} ZipEntry
 */

import { Refusal } from './refusal.js';

const LOCAL = 0x04034b50,
  CENTRAL = 0x02014b50,
  END = 0x06054b50;
const STORED = 0,
  DEFLATED = 8;
const ENCRYPTED = 1,
  SIZES_AFTER = 8,
  UTF8_NAME = 0x800;
const MAX_ENTRIES = 20000;
const FIRST_DATE = 0x21; // 1 January 1980, the first day a zip can say: the core never reads the clock

/** Codes: NOT_A_ZIP, DAMAGED, UNSUPPORTED, UNSAFE_NAME, TOO_LARGE. */
function refuse(code, detail) {
  return new Refusal(code, { detail });
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * The entries of an archive, in its order. Nothing is unpacked.
 * @param {Uint8Array} bytes
 * @returns {ZipEntry[]}
 */
export function readZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    end = findEnd(view);
  const count = view.getUint16(end + 10, true),
    start = view.getUint32(end + 16, true);
  if (count === 0xffff || start === 0xffffffff) throw refuse('UNSUPPORTED', 'a zip64 archive');
  if (count > MAX_ENTRIES) throw refuse('TOO_LARGE', `${count} entries`);
  const entries = [],
    names = new Set();
  let at = start;
  for (let i = 0; i < count; i++) {
    const { entry, next } = readEntry(bytes, view, at, end);
    if (names.has(entry.name)) throw refuse('DAMAGED', `two entries named ${entry.name}`);
    names.add(entry.name);
    entries.push(Object.freeze(entry));
    at = next;
  }
  return entries;
}

function findEnd(view) {
  const last = view.byteLength - 22;
  for (let at = last; at >= Math.max(0, last - 0xffff); at--) if (view.getUint32(at, true) === END) return at;
  throw refuse('NOT_A_ZIP', 'no end of archive');
}

function readEntry(bytes, view, at, end) {
  if (at + 46 > end || view.getUint32(at, true) !== CENTRAL) throw refuse('DAMAGED', 'the list of entries is broken');
  const u16 = (offset) => view.getUint16(at + offset, true),
    u32 = (offset) => view.getUint32(at + offset, true);
  const next = at + 46 + u16(28) + u16(30) + u16(32);
  if (next > end) throw refuse('DAMAGED', 'the list of entries is broken');
  const nameBytes = bytes.slice(at + 46, at + 46 + u16(28)),
    name = nameOf(nameBytes);
  checkName(name);
  if (u16(8) & ENCRYPTED) throw refuse('UNSUPPORTED', `${name} is encrypted`);
  const packed = packedBytes(bytes, view, u32(42), u32(20), at, name);
  return {
    entry: {
      name,
      nameBytes,
      method: u16(10),
      flags: u16(8),
      time: u16(12),
      date: u16(14),
      crc: u32(16),
      size: u32(24),
      attributes: u32(38),
      packed,
    },
    next,
  };
}

function packedBytes(bytes, view, at, length, limit, name) {
  if (at + 30 > limit || view.getUint32(at, true) !== LOCAL) throw refuse('DAMAGED', `${name} is not where the list says`);
  const from = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true);
  if (from + length > limit) throw refuse('DAMAGED', `${name} is cut short`);
  return bytes.subarray(from, from + length);
}

function nameOf(nameBytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(nameBytes);
  } catch {
    return String.fromCharCode(...nameBytes);
  }
}

/** We never unpack to a disk, but the next program may: a name that climbs out of its folder is refused. */
function checkName(name) {
  const parts = name.split(/[\\/]/);
  if (!name || parts[0] === '' || parts.includes('..') || /^[A-Za-z]:|[\x00-\x1f]/.test(name))
    throw refuse('UNSAFE_NAME', JSON.stringify(name));
}

/**
 * The bytes of an entry, unpacked, checked against its size and its sum.
 * @param {ZipEntry} entry
 * @param {number} maxBytes
 * @returns {Promise<Uint8Array>}
 */
export async function unpack(entry, maxBytes) {
  const { name, method, packed, size } = entry;
  if (size > maxBytes) throw refuse('TOO_LARGE', `${name}: ${size} bytes`);
  if (method !== STORED && method !== DEFLATED) throw refuse('UNSUPPORTED', `${name}: packing method ${method}`);
  const bytes = method === STORED ? packed : await inflate(entry);
  if (bytes.length !== size || crc32(bytes) !== entry.crc) throw refuse('DAMAGED', `${name} does not match its sum`);
  return bytes;
}

async function inflate({ name, packed, size }) {
  try {
    // an entry that unpacks to more than it says is a trap or a broken file: stop there
    return await pump(packed, new DecompressionStream('deflate-raw'), size);
  } catch (error) {
    throw refuse('DAMAGED', `${name}: ${error.message}`);
  }
}

async function pump(bytes, { writable, readable }, maxBytes = Infinity) {
  const writer = writable.getWriter(),
    reader = readable.getReader(),
    chunks = [];
  const written = writer.write(bytes).then(() => writer.close());
  written.catch(() => {}); // a failure to write comes back when reading
  let length = 0;
  for (let step = await reader.read(); !step.done; step = await reader.read()) {
    length += step.value.length;
    if (length > maxBytes) {
      reader.cancel().catch(() => {});
      throw new Error('larger than it says');
    }
    chunks.push(step.value);
  }
  await written;
  const out = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

/** An entry that is not packed: for a few bytes, and where nothing can wait. */
export function storedEntry(name, bytes) {
  return newEntry(name, bytes, STORED, bytes);
}

/** A packed entry. */
export async function packedEntry(name, bytes) {
  return newEntry(name, bytes, DEFLATED, await pump(bytes, new CompressionStream('deflate-raw')));
}

function newEntry(name, bytes, method, packed) {
  checkName(name);
  const nameBytes = new TextEncoder().encode(name),
    flags = nameBytes.length === name.length ? 0 : UTF8_NAME;
  return Object.freeze({
    name,
    nameBytes,
    method,
    flags,
    time: 0,
    date: FIRST_DATE,
    crc: crc32(bytes),
    size: bytes.length,
    attributes: 0,
    packed,
  });
}

/**
 * The archive that holds these entries, in this order. Same entries, same bytes.
 * @param {ZipEntry[]} entries
 * @returns {Uint8Array}
 */
export function writeZip(entries) {
  const length = entries.reduce((n, e) => n + 76 + 2 * e.nameBytes.length + e.packed.length, 22);
  const out = new Uint8Array(length),
    view = new DataView(out.buffer),
    starts = [];
  let at = 0;
  for (const entry of entries) {
    starts.push(at);
    view.setUint32(at, LOCAL, true);
    writeCommon(view, at + 4, entry);
    out.set(entry.nameBytes, at + 30);
    out.set(entry.packed, at + 30 + entry.nameBytes.length);
    at += 30 + entry.nameBytes.length + entry.packed.length;
  }
  const list = at;
  entries.forEach((entry, i) => {
    view.setUint32(at, CENTRAL, true);
    view.setUint16(at + 4, 20, true);
    writeCommon(view, at + 6, entry);
    view.setUint32(at + 38, entry.attributes, true);
    view.setUint32(at + 42, starts[i], true);
    out.set(entry.nameBytes, at + 46);
    at += 46 + entry.nameBytes.length;
  });
  view.setUint32(at, END, true);
  view.setUint16(at + 8, entries.length, true);
  view.setUint16(at + 10, entries.length, true);
  view.setUint32(at + 12, at - list, true);
  view.setUint32(at + 16, list, true);
  return out;
}

/**
 * The 26 bytes that the two headers of an entry have in common. Our sizes always come first, so the mark that says they come after goes
 * away.
 */
function writeCommon(view, at, { flags, method, time, date, crc, packed, size, nameBytes }) {
  [20, flags & ~SIZES_AFTER, method, time, date].forEach((value, i) => view.setUint16(at + 2 * i, value, true));
  [crc, packed.length, size].forEach((value, i) => view.setUint32(at + 10 + 4 * i, value, true));
  view.setUint16(at + 22, nameBytes.length, true);
}
