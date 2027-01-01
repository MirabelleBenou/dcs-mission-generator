/**
 * Reading a terrain file: its header, and its sections, each compressed alone. The layout is described in tools/terrain/assemble.py. It is
 * done in steps, so that the page answers in the meantime (steps.js).
 */
import { byPieces, createPace, inSteps } from './steps.js';

const MAGIC = 'DMGT';
const VERSION = 2;
const PROLOGUE = 16;
/** So many packed bytes go to the browser at a time: it unpacks them at once. */
const PACKET = 1 << 16;

/** A file that is not a terrain this version can read. `code`: 'notATerrain', 'otherVersion', 'truncated' or 'damaged'. */
export class TerrainFileError extends Error {
  /** @param {string} code @param {string} [detail] */
  constructor(code, detail) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'TerrainFileError';
    this.code = code;
  }
}

/**
 * Checks a file and unpacks it.
 * @param {Uint8Array} bytes
 * @returns {Promise<{ header: object, section: (name: string) => { meta: object, data: Uint8Array }, has: (name: string) => boolean }>}
 */
export async function readTerrainFile(bytes) {
  const { header, start } = readHeader(bytes);
  let at = start;
  const places = header.sections.map((meta) => ({ meta, from: at, to: (at += meta.bytes) }));
  if (bytes.length < at) throw new TerrainFileError('truncated', `${bytes.length} bytes of ${at}`);
  if (bytes.length > at) throw new TerrainFileError('damaged', 'bytes after the last section');
  const byName = new Map();
  for (const { meta, from, to } of places) byName.set(meta.name, { meta, data: await unpack(meta, bytes.subarray(from, to)) });
  return {
    header,
    section(name) {
      const found = byName.get(name);
      if (!found) throw new TerrainFileError('damaged', `no section ${name}`);
      return found;
    },
    has: (name) => byName.has(name),
  };
}

function readHeader(bytes) {
  const magic = String.fromCharCode(...bytes.subarray(0, MAGIC.length));
  if (!magic || !MAGIC.startsWith(magic)) throw new TerrainFileError('notATerrain');
  if (bytes.length < PROLOGUE) throw new TerrainFileError('truncated', 'no header');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint16(4, true);
  if (version !== VERSION) throw new TerrainFileError('otherVersion', `version ${version}, this reader knows ${VERSION}`);
  const start = PROLOGUE + view.getUint32(8, true);
  if (bytes.length < start) throw new TerrainFileError('truncated', 'header cut short');
  const text = bytes.subarray(PROLOGUE, start);
  if (crc32(text) !== view.getUint32(12, true)) throw new TerrainFileError('damaged', 'header');
  return { header: JSON.parse(new TextDecoder().decode(text)), start };
}

async function unpack(meta, packed) {
  if (await inSteps(checksum(packed)) !== meta.crc32) throw new TerrainFileError('damaged', meta.name);
  const stream = new DecompressionStream('deflate-raw');
  const sent = send(packed, stream.writable.getWriter());
  const out = new Uint8Array(meta.rawBytes);
  const reader = stream.readable.getReader();
  let at = 0;
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    out.set(part.value, at);
    at += part.value.length;
  }
  await sent;
  if (at !== out.length) throw new TerrainFileError('damaged', meta.name);
  return out;
}

async function send(packed, writer) {
  const pace = createPace();
  for (let from = 0; from < packed.length; from += PACKET) {
    await writer.write(packed.subarray(from, from + PACKET));
    await pace();
  }
  await writer.close();
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let bit = 0; bit < 8; bit++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  return c;
});

/** The checksum of some bytes more. */
function goOn(c, bytes, from, to) {
  for (let i = from; i < to; i++) c = (c >>> 8) ^ CRC_TABLE[(c ^ bytes[i]) & 255];
  return c;
}

const crc32 = (bytes) => ~goOn(-1, bytes, 0, bytes.length) >>> 0;

function* checksum(bytes) {
  let c = -1;
  yield* byPieces(bytes.length, (from, to) => {
    c = goOn(c, bytes, from, to);
  });
  return ~c >>> 0;
}
