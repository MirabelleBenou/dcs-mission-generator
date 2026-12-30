/** A stream of random numbers that depends on its text and nothing else. */

/**
 * @param {...(string|number)} parts what names the stream: the seed, then the slot it serves
 * @returns {() => number} numbers in [0, 1[
 */
export function createRandom(...parts) {
  let state = hash(parts.join('|'));
  return () => {
    state = (state + 0x6D2B79F5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SEED_LETTERS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
/** A seed that can be read aloud, from a chance that is not one of these streams. @param {() => number} random */
export const seedFrom = (random) => Array.from({ length: 6 }, (_, i) => (i === 4 ? '-' : '') + pick(random, SEED_LETTERS)).join('');

/** One item of a list that is not empty. */
export const pick = (random, list) => list[Math.floor(random() * list.length)];

/** A number between two bounds. */
export const between = (random, low, high) => low + random() * (high - low);

function hash(text) {
  let h = 1779033703 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return h >>> 0;
}
