/** Flat shapes, and the metres between them: a point, a line or a polygon, `{ points, isFull, reachM }`, `reachM` being all around it. */
import { offset } from './geo.js';

const pointsOf = (path) => path.map(([x, y]) => ({ x, y }));

export const discAt = ({ x, y }, reachM) => ({ points: [{ x, y }], isFull: false, reachM });
/** A box around its middle. @param {number[]} sizeM  its length, along the heading, and its width */
export const boxAt = (middle, headingDeg, [length, width]) => ({
  points: [[0.5, 0.5], [0.5, -0.5], [-0.5, -0.5], [-0.5, 0.5]]
    .map(([ahead, right]) => offset(middle, headingDeg, ahead * length, right * width)),
  isFull: true,
  reachM: 0,
});
/** @param {number[][]} path */
export const areaOf = (path) => ({ points: pointsOf(path), isFull: true, reachM: 0 });
export const lineOf = (path) => ({ points: pointsOf(path), isFull: false, reachM: 0 });

const sidesOf = ({ points, isFull }) => (points.length === 1 ? [[points[0], points[0]]]
  : points.slice(isFull ? 0 : 1).map((point, i) => [points.at(isFull ? i - 1 : i), point]));

/** Is a point inside of a polygon? */
export const isInside = ({ x, y }, { points, isFull }) => isFull && sidesOf({ points, isFull })
  .filter(([a, b]) => a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x).length % 2 === 1;

function fromSide({ x, y }, [a, b]) {
  const [dx, dy] = [b.x - a.x, b.y - a.y],
    share = Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(a.x + dx * share - x, a.y + dy * share - y);
}

const turnOf = (a, b, c) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
const isCrossed = ([a, b], [c, d]) => turnOf(a, b, c) * turnOf(a, b, d) < 0 && turnOf(c, d, a) * turnOf(c, d, b) < 0;

const between = (one, other) => (isCrossed(one, other) ? 0
  : Math.min(...one.map((end) => fromSide(end, other)), ...other.map((end) => fromSide(end, one))));

/** The metres between two shapes, none or less when they touch. */
export function gapM(one, other) {
  const metres = isInside(one.points[0], other) || isInside(other.points[0], one) ? 0
    : Math.min(...sidesOf(one).flatMap((side) => sidesOf(other).map((its) => between(side, its))));
  return metres - one.reachM - other.reachM;
}
