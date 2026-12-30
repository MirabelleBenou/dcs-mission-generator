/**
 * Whose way is whose, by one rule for the map of the page and for that of the briefing: every flight has a « WP1 », so a single flight says
 * its points, and each has its name once, on its way. Pure.
 *
 * @typedef {{ x: number, y: number }} Point  in pixels, or in any other unit where APART means something
 */

/** The parts of a leg where a name may stand, then those where a letter, which is shorter, may as well. */
const ALONG = [1 / 2, 1 / 3, 2 / 3, 1 / 5, 4 / 5];
const ALONG_CLOSER = [...ALONG, 2 / 5, 3 / 5, 1 / 4, 3 / 4, 1 / 10, 9 / 10];
/** Closer than that to another way, a name could be that of the other one. */
const APART = 16;

/**
 * The places for a name on a way, the best first: away from the other ways, on the longest legs, in their middle.
 * @param {Point[]} route
 * @param {Point[][]} others
 * @param {boolean} [isShort]  is it only a letter?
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

/** How far from its start a way says its letter, in pixels: each flight of a base finds a place of its own. */
const FROM_START = [26, 44, 62, 80, 98];

/** The places for the letter of a way: along it, the closest to its start first; none on a way that is too short. @param {Point[]} route */
export function placesAtStart(route) {
  return FROM_START.flatMap((away) => {
    let left = away;
    for (const leg of route.slice(1).map((to, i) => [route[i], to])) {
      const long = lengthOf(leg),
        [a, b] = leg;
      if (left <= long) return [{ x: a.x + ((b.x - a.x) * left) / long, y: a.y + ((b.y - a.y) * left) / long }];
      left -= long;
    }
    return [];
  });
}

const lengthOf = ([a, b]) => Math.hypot(b.x - a.x, b.y - a.y);

/** From a point to the closest one of a leg. */
function toLeg({ x, y }, [a, b]) {
  const [right, down] = [b.x - a.x, b.y - a.y],
    square = right ** 2 + down ** 2;
  const part = square ? Math.min(1, Math.max(0, ((x - a.x) * right + (y - a.y) * down) / square)) : 0;
  return Math.hypot(a.x + right * part - x, a.y + down * part - y);
}
