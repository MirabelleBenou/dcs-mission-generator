/**
 * The drawing of an airfield, from DCS Airfield Charts, as the host of the suite serves it (contract `dcs-plans-v1`): an index for each
 * theatre, `<theatre>/index.json`, and one SVG for each airfield beside it. What comes from the network never enters the page as it is:
 * only shapes and the attributes that draw them are copied into new elements. Nothing is asked before somebody opens a plan.
 */

const FORMAT = 'dcs-plans-v1';
const SVG = 'http://www.w3.org/2000/svg';
const SHAPES = ['svg', 'g', 'path', 'polygon', 'polyline', 'rect', 'circle', 'line'];
const DRAWING = ['d', 'points', 'x', 'y', 'width', 'height', 'cx', 'cy', 'r', 'rx', 'ry', 'x1', 'y1', 'x2', 'y2', 'fill', 'stroke',
  'stroke-width', 'fill-rule', 'opacity', 'transform'];
/** A value that could ask for something elsewhere; a backslash would hide `url(` from this very test. */
const NOT_A_VALUE = /url\s*\(|javascript:|[<>\\]/i;
const MOST_INDEX = 500000, MOST_SVG = 3000000, MOST_NODES = 60000;
const FILE = /^[\w-][\w.-]*\.svg$/;

const indexes = new Map(), drawings = new Map();

/** What an address answers, as text, and no more than `most` characters of it. */
async function textAt(address, most, options) {
  const response = await fetch(address, options);
  if (!response.ok) throw new Error(`http ${response.status}`);
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let text = '';
  for (let piece = await reader.read(); !piece.done; piece = await reader.read()) {
    text += decoder.decode(piece.value, { stream: true });
    if (text.length > most) {
      reader.cancel();
      throw new Error('too big');
    }
  }
  return text + decoder.decode();
}

/** Asked once in a session; a failure is not kept, so that the next opening asks again. */
function once(cache, key, ask) {
  if (!cache.has(key)) {
    const asked = ask();
    cache.set(key, asked);
    asked.catch(() => cache.delete(key));
  }
  return cache.get(key);
}

async function readIndex(address) {
  const index = JSON.parse(await textAt(address, MOST_INDEX, { cache: 'no-cache' }));
  if (index?.format !== FORMAT || !index.plans || typeof index.plans !== 'object') throw new Error('format');
  return index;
}

/** The shapes of an SVG and the attributes that draw them, in a new `<g>`, or null when there is nothing to draw. */
export function cleanDrawing(text) {
  const parsed = new DOMParser().parseFromString(text, 'image/svg+xml'), root = parsed.documentElement;
  if (root?.localName !== 'svg' || root.namespaceURI !== SVG || parsed.getElementsByTagName('parsererror').length) return null;
  const kept = document.createElementNS(SVG, 'g');
  let count = 0;
  const copy = (from, into) => {
    for (const child of from.children) {
      if (child.namespaceURI !== SVG || !SHAPES.includes(child.localName) || ++count > MOST_NODES) continue;
      const shape = document.createElementNS(SVG, child.localName);
      for (const { namespaceURI, name, value } of child.attributes) {
        if (namespaceURI === null && DRAWING.includes(name) && !NOT_A_VALUE.test(value)) shape.setAttribute(name, value);
      }
      into.append(shape);
      copy(child, shape);
    }
  };
  copy(root, kept);
  return kept.firstChild ? kept : null;
}

/** The entry of the index for an airfield, checked. */
const isEntry = entry => FILE.test(entry?.fichier) && Number.isFinite(entry.S) && entry.S > 0
  && Number.isFinite(entry.OX) && Number.isFinite(entry.OY);

/**
 * The plan of an airfield, `{ drawing, S, OX, OY }` with a drawing of its own for the caller; null when there is none to be had.
 * A point of the game, x north and y east, is at `OX + y·S`, `OY - x·S` of the drawing.
 * @param {string} base  the address of the plans, with its last slash
 * @returns {Promise<{ drawing: SVGElement, S: number, OX: number, OY: number } | null>}
 */
export async function planOf(base, theatre, airfieldId) {
  try {
    const folder = `${base}${encodeURIComponent(theatre)}/`;
    const { plans } = await once(indexes, folder, () => readIndex(`${folder}index.json`));
    const entry = Object.hasOwn(plans, airfieldId) ? plans[airfieldId] : null;
    if (!isEntry(entry)) return null;
    const drawing = await once(drawings, folder + entry.fichier, async () => {
      const clean = cleanDrawing(await textAt(folder + entry.fichier, MOST_SVG));
      if (!clean) throw new Error('drawing');
      return clean;
    });
    return { drawing: drawing.cloneNode(true), S: entry.S, OX: entry.OX, OY: entry.OY };
  } catch {
    return null;
  }
}
