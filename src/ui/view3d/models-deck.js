/** A ship whose deck has a plan (`tables.decks`): its deck and its island at their true outline, so that what is put there stands on it. */
import { METAL, SIDE, SIDE_DARK, SIDE_LIGHT } from './shape.js';

/** The steel of a deck, and of its lifts: what stands there has the colour of its side, and shows on it. */
const STEEL = [0.78, 0.5], LIFT = [0.78, 0.38];

/** The height of the deck, of that of the whole: as the carriers without a plan have it. */
export const DECK_SHARE = 0.34 * 1.08;
const HULL_SHARE = 0.62, SLAB_M = 2.5;         // how wide the hull is at the water; how thick the deck is over it
const LINE_M = 0.05;                           // over the deck, so that what is drawn on it shows

const crossOf = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

/** A polygon cut in triangles: one corner after the other goes, when nothing of the rest is in it. */
export function trianglesOf(path) {
  const nextOf = (i) => path[(i + 1) % path.length], turns = Math.sign(path.reduce((sum, p, i) => sum + crossOf([0, 0], p, nextOf(i)), 0));
  const left = [...path], triangles = [];
  const isEar = (a, b, c) => crossOf(a, b, c) * turns > 0 && left.every((p) => p === a || p === b || p === c
    || [[a, b], [b, c], [c, a]].some(([from, to]) => crossOf(from, to, p) * turns < 0));
  while (left.length > 2) {
    const cornersAt = (i) => [left.at(i - 1), left[i], left[(i + 1) % left.length]];
    const found = left.findIndex((_, i) => isEar(...cornersAt(i))), at = found < 0 ? 0 : found;
    if (found >= 0) triangles.push(cornersAt(at));
    left.splice(at, 1);
  }
  return triangles;
}

/** What stands on an outline, from one height to another; `narrow`: how wide it is at its foot. */
function rise(shape, [side, top], path, [foot, head], narrow = 1) {
  const at = ([ahead, right], up) => [ahead, up, up === foot ? right * narrow : right];
  const middle = [path.reduce((sum, [ahead]) => sum + ahead, 0) / path.length, (foot + head) / 2,
    path.reduce((sum, [, right]) => sum + right, 0) / path.length];
  path.forEach((point, i) => {
    const next = path[(i + 1) % path.length];
    shape.face(side, [at(point, foot), at(next, foot), at(next, head), at(point, head)], middle);
  });
  // no line along the edges of a triangle: the deck is one
  for (const [a, b, c] of trianglesOf(path)) {
    shape.face(top, [a, b, c, a].map((point) => at(point, head)), [middle[0], foot, middle[2]], [0.5, 0.5]);
  }
}

/** @param {{ sizeM: number[], plan: { outline: number[][], island: number[][][], lifts: number[][][] } }} size */
export function plannedDeck(shape, { sizeM: [, , height], plan: { outline, island, lifts } }) {
  const deck = height * DECK_SHARE, top = height * 0.74;
  rise(shape, [SIDE_DARK, SIDE_DARK], outline, [0, deck - SLAB_M], HULL_SHARE);
  rise(shape, [SIDE, STEEL], outline, [deck - SLAB_M, deck]);
  for (const lift of lifts) rise(shape, [LIFT, LIFT], lift, [deck - SLAB_M, deck + LINE_M]);
  for (const path of island) {
    rise(shape, [SIDE_LIGHT, SIDE_LIGHT], path, [deck, top]);
    const middle = [0, 1].map((axis) => (Math.min(...path.map((p) => p[axis])) + Math.max(...path.map((p) => p[axis]))) / 2);
    shape.post(METAL, middle[0], middle[1], [top, height], [0.8, 0.3], { sides: 6 });
  }
}
