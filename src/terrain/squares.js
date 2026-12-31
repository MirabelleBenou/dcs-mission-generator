/**
 * The sea in squares, for a map without a terrain file and for what lies beyond the tiles of the others: what is surely open water, what is
 * surely land, and the rest.
 */

export const SQUARES = { w: 'water', l: 'land', s: 'unknown' };
const RUN = /([0-9A-Z]+)([wls])/g;

/**
 * @param {{ cellM: number, minX: number, minY: number, rows: string }} sea  the rows from the south, each from the west: « 1Fw3s2Al », how
 *   many squares in base 36 and what they are; an empty row is the one before
 * @returns {{ at: (point: { x: number, y: number }) => 'water' | 'land' | 'unknown' }}
 */
export function readSquares({ cellM, minX, minY, rows }) {
  let before = null;
  const all = rows.split(';').map((text) => (text ? (before = runsOf(text)) : before));
  return {
    at({ x, y }) {
      const row = all[Math.floor((x - minX) / cellM)],
        column = Math.floor((y - minY) / cellM);
      return column < 0 ? SQUARES.s : (row?.find(({ end }) => column < end)?.kind ?? SQUARES.s);
    },
  };
}

function runsOf(text) {
  let end = 0;
  return [...text.matchAll(RUN)].map(([, count, kind]) => ({ end: (end += parseInt(count, 36)), kind: SQUARES[kind] }));
}
