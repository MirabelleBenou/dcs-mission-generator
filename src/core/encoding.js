/**
 * The bytes of a text and back. DCS writes UTF-8; old missions, or those of other tools, may have bytes of another encoding in them. Each
 * byte that is no character of UTF-8 is read as one of the low surrogates U+DC80..U+DCFF, as Python does, and written back as that byte.
 */

const RE_STRANGE = /([\udc80-\udcff])/u; // with `u`, only those that are not the second half of a character
const LOW = 0xdc00;

/** @returns {{ text: string, utf8: boolean }}  not `utf8`: it has bytes of another encoding */
export function decode(bytes) {
  try {
    return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes), utf8: true };
  } catch {
    return { text: decodeStrange(bytes), utf8: false };
  }
}

export function encode(text) {
  const encoder = new TextEncoder();
  if (!RE_STRANGE.test(text)) return encoder.encode(text);
  const parts = text.split(RE_STRANGE).map((part, i) => (i % 2 ? Uint8Array.of(part.charCodeAt(0) - LOW) : encoder.encode(part)));
  const bytes = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  return bytes;
}

/** How many bytes the character that starts here takes, or 0 if this byte starts none. */
function lengthAt(bytes, at) {
  const lead = bytes[at];
  if (lead < 0x80) return 1;
  const length = lead >= 0xc2 && lead < 0xe0 ? 2 : lead >= 0xe0 && lead < 0xf0 ? 3 : lead >= 0xf0 && lead < 0xf5 ? 4 : 0;
  if (!length || at + length > bytes.length) return 0;
  for (let i = 1; i < length; i++) if ((bytes[at + i] & 0xc0) !== 0x80) return 0;
  const second = bytes[at + 1];
  // too long a form, a surrogate, or beyond the last character
  if ((lead === 0xe0 && second < 0xa0) || (lead === 0xed && second > 0x9f)) return 0;
  return (lead === 0xf0 && second < 0x90) || (lead === 0xf4 && second > 0x8f) ? 0 : length;
}

function decodeStrange(bytes) {
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true }),
    parts = [];
  let from = 0;
  for (let at = 0; at < bytes.length;) {
    const length = lengthAt(bytes, at);
    if (!length) {
      parts.push(decoder.decode(bytes.subarray(from, at)), String.fromCharCode(LOW + bytes[at]));
      from = at + 1;
    }
    at += length || 1;
  }
  return parts.join('') + decoder.decode(bytes.subarray(from));
}
