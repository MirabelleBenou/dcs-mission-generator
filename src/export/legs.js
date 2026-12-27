/** What a route says: the way out, the last leg before the objective, the way back. */
import { distance, headingTo } from '../core/geo.js';

/**
 * @param {import('./flights.js').RoutePoint[]} route
 * @returns {{ start: object, out: object[], attack: { from: object, headingDeg: number } | null, target: object | null, back: object[],
 *   end: object, headingDeg: number, lengthM: number } | null}  `out` and `back`: the points between; null when there is no way to go
 */
export function legsOf(route) {
  const flown = route.filter((p, i) => i === 0 || distance(p, route[i - 1]) > 1);
  if (flown.length < 2) return null;
  const at = flown.findIndex((p) => p.isTarget),
    last = flown.length - 1,
    [start, next] = flown;
  const lengthM = flown.slice(1).reduce((sum, p, i) => sum + distance(flown[i], p), 0),
    shared = { start, end: flown[last], headingDeg: headingTo(start, next), lengthM };
  if (at < 1) return { ...shared, out: flown.slice(1, last), attack: null, target: null, back: [] };
  const from = flown[at - 1];
  return {
    ...shared,
    out: flown.slice(1, at),
    attack: at > 1 ? { from, headingDeg: headingTo(from, flown[at]) } : null,
    target: flown[at],
    back: flown.slice(at + 1, last),
  };
}

/**
 * The flights that go the same way are told together: they start alike, from the same base, and their points are the same.
 * @param {import('./flights.js').Flight[]} flights
 * @param {(point: object) => unknown} [and]  what else must be the same, for each point
 */
export function together(flights, and = () => null) {
  const groups = new Map();
  for (const flight of flights) {
    const way = flight.route.slice(1).map((p) => [p.name, Math.round(p.x), Math.round(p.y), and(p)]),
      key = JSON.stringify([flight.start, flight.onPad, flight.base?.id ?? null, way]);
    groups.set(key, [...(groups.get(key) ?? []), flight]);
  }
  return [...groups.values()];
}

/** How close a route comes to a place, in metres. */
export function passesAtM(route, place) {
  const toLeg = (a, b) => {
    const [dx, dy] = [b.x - a.x, b.y - a.y],
      square = dx * dx + dy * dy,
      share = square ? Math.min(1, Math.max(0, ((place.x - a.x) * dx + (place.y - a.y) * dy) / square)) : 0;
    return Math.hypot(a.x + share * dx - place.x, a.y + share * dy - place.y);
  };
  return Math.min(...route.map((p, i) => toLeg(route[Math.max(0, i - 1)], p)));
}
