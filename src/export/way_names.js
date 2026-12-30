/**
 * Whose way is whose, by one rule for the map of the page and for that of the briefing: every flight has a « WP1 », so a single flight says
 * its points, and each has its name once, on its way. Pure.
 *
 * @typedef {{ x: number, y: number }} Point  in pixels, or in any other unit where APART means something
 */

/** The parts of a leg where a name may stand, then those where a number, which is shorter, may as well. */
const ALONG = [1 / 2, 1 / 3, 2 / 3, 1 / 5, 4 / 5];
const ALONG_CLOSER = [...ALONG, 2 / 5, 3 / 5, 1 / 4, 3 / 4, 1 / 10, 9 / 10];
/** Closer than that to another way, a name could be that of the other one. */
const APART = 16;

/**
 * The places for a name on a way, the best first: away from the other ways, on the longest legs, in their middle.
 * @param {Point[]} route
 * @param {Point[][]} others
 * @param {boolean} [isShort]  is it only a number?
 * @returns {Point[]}
 */
export function placesOnRoute(route, others, isShort = false) {
  const legsOf = (points) => points.slice(1).map((to, i) => [points[i], to]),
    theirs = others.flatMap(legsOf);
  const between = ([a, b], part) => ({ x: a.x + (b.x - a.x) * part, y: a.y + (b.y - a.y) * part });
  const legs = legsOf(route).sort((a, b) => lengthOf(b) - lengthOf(a)),
    places = (isShort ? ALONG_CLOSER : ALONG).flatMap((part) => legs.map((leg) => between(leg, part)));
  const isApart = (place) => theirs.every((leg) => toLeg(place, leg) >= APART);
  return [...places.filter(isApart), ...places.filter((place) => !isApart(place))];
}

/**
 * A few letters for each of these names, where the whole of it has no room: the number at its end, the same as on the timeline. None when
 * two of them would then read the same.
 * @param {string[]} names
 * @returns {string[]}  '' without any
 */
export function shortNames(names) {
  const numbers = names.map((name) => name.match(/\d+$/)?.[0] ?? '');
  return numbers.map((number, i) => (number !== names[i] && numbers.indexOf(number) === numbers.lastIndexOf(number) ? number : ''));
}

const lengthOf = ([a, b]) => Math.hypot(b.x - a.x, b.y - a.y);

/** From a point to the closest one of a leg. */
function toLeg({ x, y }, [a, b]) {
  const [right, down] = [b.x - a.x, b.y - a.y],
    square = right ** 2 + down ** 2;
  const part = square ? Math.min(1, Math.max(0, ((x - a.x) * right + (y - a.y) * down) / square)) : 0;
  return Math.hypot(a.x + right * part - x, a.y + down * part - y);
}
