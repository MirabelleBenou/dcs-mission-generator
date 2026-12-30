/** Long work in short pieces, so that the picture goes on moving meanwhile. */
const PIECE_MS = 8;

/** @typedef {() => Promise<void> | void} Breathe  to await between two pieces: it lets the page live when the last ones took their time */

/** For what somebody waits for: it goes on without a pause. @type {Breathe} */
export const inOneGo = () => {};

/** @returns {Breathe} */
export function breather() {
  let since = performance.now();
  return () => {
    if (performance.now() - since < PIECE_MS) return undefined;
    return new Promise(done => setTimeout(done)).then(() => {
      since = performance.now();
    });
  };
}
