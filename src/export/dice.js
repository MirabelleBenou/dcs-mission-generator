/** Numbers and ids that look random and are not: the same text gives the same ones. */

const LETTERS = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** A stream of numbers in [0, 1) from a text (FNV-1a, then mulberry32). */
export function diceOf(text) {
  let seed = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) seed = Math.imul(seed ^ text.charCodeAt(i), 0x01000193);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The id of a thing in a file: 12 small letters and digits, as Mission Plan wants them. */
export function idOf(seed, what) {
  const dice = diceOf(`${seed} ${what}`);
  return Array.from({ length: 12 }, () => LETTERS[Math.floor(dice() * LETTERS.length)]).join('');
}
