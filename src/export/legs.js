/** What a route says: the way out, the last leg before the objective, the way back. */
import { distance, headingTo } from '../core/geo.js';

/** The place in a route of the point over the objective: the one that has the hour of the flight, else the first; -1 when none is. */
export function targetIn(route) {
  const at = route.findIndex((p) => p.isKey);
  return at < 0 ? route.findIndex((p) => p.isTarget) : at;
}

/** The length of a route, in metres. @param {{ x: number, y: number }[]} route */
export const lengthOf = (route) => route.slice(1).reduce((sum, p, i) => sum + distance(route[i], p), 0);

/**
 * @param {import('./flights.js').RoutePoint[]} route
 * @returns {{ start: object, out: object[], attack: { from: object, headingDeg: number } | null, target: object | null, back: object[],
 *   end: object, headingDeg: number } | null}  `out` and `back`: the points between; null when there is no way to go
 */
export function legsOf(route) {
  const flown = route.filter((p, i) => i === 0 || distance(p, route[i - 1]) > 1);
  if (flown.length < 2) return null;
  const at = targetIn(flown),
    last = flown.length - 1,
    [start, next] = flown;
  const shared = { start, end: flown[last], headingDeg: headingTo(start, next) };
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
      key = JSON.stringify([flight.start, flight.onPad, flight.pad, flight.base?.id ?? null, way]);
    groups.set(key, [...(groups.get(key) ?? []), flight]);
  }
  return [...groups.values()];
}

/**
 * Where a route comes closest to a place: how far from it, and at what hour, as if each leg were flown at one speed.
 * @param {{ x: number, y: number, etaS: number }[]} route
 * @returns {{ awayM: number, etaS: number }}
 */
export function closestTo(route, place) {
  const onLeg = (a, b) => {
    const [dx, dy] = [b.x - a.x, b.y - a.y],
      square = dx * dx + dy * dy,
      share = square ? Math.min(1, Math.max(0, ((place.x - a.x) * dx + (place.y - a.y) * dy) / square)) : 0;
    return { awayM: Math.hypot(a.x + share * dx - place.x, a.y + share * dy - place.y), etaS: a.etaS + share * (b.etaS - a.etaS) };
  };
  return route.map((p, i) => onLeg(route[Math.max(0, i - 1)], p)).reduce((best, one) => (one.awayM < best.awayM ? one : best));
}

/** How close a route comes to a place, in metres. */
export const passesAtM = (route, place) => closestTo(route, place).awayM;
