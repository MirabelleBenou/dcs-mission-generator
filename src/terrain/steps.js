/**
 * A long work, cut into steps so that the page answers in the meantime: a terrain takes a phone two seconds. What works is a generator that
 * stops (`yield`) after each piece; `inSteps` lets it go on for a few milliseconds at a time.
 */

/** How long the page may wait for its turn: a picture lasts 16. */
const SLICE_MS = 12;
/** How many things are done between two stops: about a millisecond here, five times as much on a phone. */
const PIECE = 1 << 14;

/** Not a timer: the browser slows down those of a page that is hidden, and the terrain would take a minute. */
const rest = () => new Promise((resolve) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    port1.close();
    resolve();
  };
  port2.postMessage(null);
});

/** Does a work to its end. @template T @param {Generator<void, T>} work @returns {Promise<T>} */
export async function inSteps(work) {
  let since = performance.now();
  for (let step = work.next(); ; step = work.next()) {
    if (step.done) return step.value;
    if (performance.now() - since < SLICE_MS) continue;
    await rest();
    since = performance.now();
  }
}

/** For a work made of promises: to await between two parts of it. @returns {() => Promise<void>} */
export function createPace() {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < SLICE_MS) return;
    await rest();
    since = performance.now();
  };
}

/** From 0 to `count`, a piece after the other. @param {number} count @param {(from: number, to: number) => void} work */
export const byPieces = function* (count, work) {
  for (let from = 0; from < count; from += PIECE) {
    work(from, Math.min(count, from + PIECE));
    yield;
  }
};
