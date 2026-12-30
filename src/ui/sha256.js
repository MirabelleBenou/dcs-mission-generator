/**
 * SHA-256 (FIPS 180-4). The one of the browser only exists on a page served over https or opened from the disk; ours works anywhere, and a
 * terrain file takes it a tenth of a second here, a second on a phone: in steps, so that the page answers.
 */
import { inSteps } from '../terrain/steps.js';

const PRIMES = firstPrimes(64);
const fraction = root => ((root - Math.floor(root)) * 2 ** 32) | 0;
const ROUND = Int32Array.from(PRIMES, prime => fraction(Math.cbrt(prime)));
const START = PRIMES.slice(0, 8).map(prime => fraction(Math.sqrt(prime)));
const BLOCK = 64, STEP = 1024 * BLOCK;

function firstPrimes(count) {
  const found = [];
  for (let n = 2; found.length < count; n++) if (found.every(prime => n % prime)) found.push(n);
  return found;
}

/** The fingerprint of these bytes, in hexadecimal. @param {Uint8Array} bytes @returns {Promise<string>} */
export const sha256 = bytes => inSteps(fingerprint(bytes));

function* fingerprint(bytes) {
  const state = Int32Array.from(START), words = new Int32Array(64);
  const whole = bytes.length - (bytes.length % BLOCK);
  for (let from = 0; from < whole; from += STEP) {
    hashBlocks(state, words, bytes.subarray(from, Math.min(whole, from + STEP)));
    yield;
  }
  hashBlocks(state, words, lastBlocks(bytes, whole));
  return [...state].map(word => (word >>> 0).toString(16).padStart(8, '0')).join('');
}

/** What is left, a bit at 1, zeros, and the length in bits. */
function lastBlocks(bytes, whole) {
  const rest = bytes.subarray(whole), last = new Uint8Array(rest.length + 9 > BLOCK ? 2 * BLOCK : BLOCK);
  last.set(rest);
  last[rest.length] = 0x80;
  new DataView(last.buffer).setBigUint64(last.length - 8, BigInt(bytes.length) * 8n);
  return last;
}

function hashBlocks(state, w, bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 0; at < bytes.length; at += BLOCK) {
    for (let i = 0; i < 16; i++) w[i] = view.getInt32(at + 4 * i);
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15], y = w[i - 2];
      const low = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
      const high = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
      w[i] = (w[i - 16] + low + w[i - 7] + high) | 0;
    }
    mix(state, w);
  }
}

function mix(state, w) {
  let [a, b, c, d, e, f, g, h] = state;
  for (let i = 0; i < 64; i++) {
    const high = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
    const one = (h + high + ((e & f) ^ (~e & g)) + ROUND[i] + w[i]) | 0;
    const low = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
    const two = (low + ((a & b) ^ (a & c) ^ (b & c))) | 0;
    h = g; g = f; f = e; e = (d + one) | 0;
    d = c; c = b; b = a; a = (one + two) | 0;
  }
  [a, b, c, d, e, f, g, h].forEach((value, i) => { state[i] = (state[i] + value) | 0; });
}
