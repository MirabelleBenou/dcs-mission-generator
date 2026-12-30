/** Where the drawings are: whether one is far from the objective, which the next draw may have moved. */
import { distance, offset } from '../core/geo.js';
import { drawnItems } from './f10.js';
import { passesAtM } from './legs.js';

/** Farther than that from the objective, a drawing speaks of something else. */
const FAR_M = 20000;
const DRAWN = 'drawn';

/** Places around a drawing, enough to show all of it. @param {import('../core/f10.js').Drawing} drawing */
export const placesOf = ({ points, pos, radiusM = 0 }) => points ?? [0, 90, 180, 270].map((deg) => offset(pos, deg, radiusM));

/** How far a drawing is from a place, in metres: nothing for one that goes around it. */
function awayM({ kind, points, pos, radiusM = 0 }, place) {
  if (!points) return Math.max(0, distance(pos, place) - radiusM);
  if (kind !== 'area') return passesAtM(points, place);
  return isWithin(points, place) ? 0 : passesAtM([...points, points[0]], place);
}

function isWithin(points, { x, y }) {
  const isCrossed = (a, b) => a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x;
  return points.filter((point, i) => isCrossed(point, points.at(i - 1))).length % 2 === 1;
}

/**
 * What the user drew himself, that goes to DCS, and all of which is far from this place.
 * @param {import('../core/state.js').State} state
 * @param {{ x: number, y: number }} place
 * @returns {{ names: string[], places: { x: number, y: number }[] }}  the name of each, and where they are
 */
export function farDrawings(state, place) {
  const far = drawnItems(state).filter(
    ({ layer, made }) => layer.source?.kind === DRAWN && made.length > 0 && made.every((drawing) => awayM(drawing, place) > FAR_M),
  );
  return { names: far.map(({ name }) => name), places: far.flatMap(({ made }) => made.flatMap(placesOf)) };
}
