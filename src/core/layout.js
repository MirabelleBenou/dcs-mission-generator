/** The layouts of a group at its start. Not to be confused with the formation it marches in, which each point of the route carries. */
import { offset } from './geo.js';

/** What DCS takes in one ground group. */
export const MAX_VEHICLES = 99;
const DIAGONAL = Math.SQRT1_2;

/** The side of unit `i` of a wedge or a line: left and right in turn, and how far it is from the middle. */
function wing(i) {
  return { side: i % 2 ? -1 : 1, rank: Math.ceil(i / 2) };
}

/** Each layout gives the place of unit `i`, ahead and to the right of the first one, for a spacing of 1. */
const LAYOUTS = {
  column: (i) => [-i, 0],
  line: (i) => [0, wing(i).side * wing(i).rank],
  wedge: (i) => [-wing(i).rank * DIAGONAL, wing(i).side * wing(i).rank * DIAGONAL],
  vee: (i) => [wing(i).rank * DIAGONAL, wing(i).side * wing(i).rank * DIAGONAL],
  diamond: (i) => {
    const [ahead, right] = [
      [0, 0],
      [-1, -1],
      [-1, 1],
      [-2, 0],
    ][i % 4];
    return [ahead * DIAGONAL - Math.floor(i / 4) * (2 * DIAGONAL + 1), right * DIAGONAL];
  },
  echelonLeft: (i) => [-i * DIAGONAL, -i * DIAGONAL],
  echelonRight: (i) => [-i * DIAGONAL, i * DIAGONAL],
};

export const LAYOUT_NAMES = Object.keys(LAYOUTS);
export const MIN_SPACING_M = 8;
export const USUAL_SPACING_M = 40;

/** The places of `count` units laid out from `first`, which keeps its own. */
export function placesOf(layout, count, first, headingDeg, spacingM) {
  return Array.from({ length: count }, (_, i) => {
    const [ahead, right] = LAYOUTS[layout](i);
    return i ? offset(first, headingDeg, ahead * spacingM, right * spacingM) : { x: first.x, y: first.y };
  });
}
