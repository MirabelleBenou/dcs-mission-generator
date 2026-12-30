/** Files that travel in the page itself: the offline page carries the terrain, in an element that the browser does not read. */

const SLICE = 1 << 20;             // characters of base64, a multiple of 4: one slice takes a few milliseconds
const pause = () => new Promise(resolve => setTimeout(resolve));

const elementOf = name => document.querySelector(`script[data-file="${CSS.escape(name)}"]`);
/** Does the page carry this file? @param {string} name */
export const isEmbedded = name => Boolean(elementOf(name));

/**
 * The bytes of a file of the page, or null if the page does not carry it. Decoded slice by slice, so that the page keeps answering.
 * @param {string} name
 * @returns {Promise<Uint8Array|null>}
 */
export async function embeddedFile(name) {
  const text = elementOf(name)?.textContent;
  if (!text) return null;
  const bytes = new Uint8Array(text.length / 4 * 3 - (text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0));
  for (let from = 0; from < text.length; from += SLICE) {
    const slice = atob(text.slice(from, from + SLICE)), at = from / 4 * 3;
    for (let i = 0; i < slice.length; i++) bytes[at + i] = slice.charCodeAt(i);
    await pause();
  }
  return bytes;
}
