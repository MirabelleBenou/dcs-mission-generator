/** Who fights on the ground, and how far a road stays from them: a column that meets troops has its battle without the players. */

import { distance } from '../core/geo.js';
import { distanceToPath } from './geometry.js';

const FIGHTS = new Set(['tank', 'carrier', 'infantry', 'artillery', 'aaa', 'sam']);
/** Out of sight and out of range of everything that fights on the ground. */
export const ARMED_CLEARANCE_M = 5000;
/** A vehicle in the way is driven over, or stops everybody. */
const ON_THE_ROAD_M = 25;

/** Where the groups of a side that can fight are, and where they go. */
export const armedPlaces = ({ groups }, side, { vehicles }) => groups
  .filter((g) => g.side === side && g.category === 'vehicle' && !g.dead)
  .filter((g) => g.units.some(({ type }) => FIGHTS.has(vehicles.types[type]?.family)))
  .flatMap((g) => [g, ...g.route.slice(1)].map(({ x, y }) => ({ x, y })));

/** The places closer than this to a way, with the distance. The box around the way answers for most of them. */
export function placesNear(points, places, withinM) {
  const [xs, ys] = ['x', 'y'].map((axis) => points.map((p) => p[axis]));
  const box = { x: [Math.min(...xs) - withinM, Math.max(...xs) + withinM], y: [Math.min(...ys) - withinM, Math.max(...ys) + withinM] };
  const isInBox = (p) => p.x >= box.x[0] && p.x <= box.x[1] && p.y >= box.y[0] && p.y <= box.y[1];
  return places.filter(isInBox).map((place) => ({ place, metres: distanceToPath(place, points) })).filter(({ metres }) => metres < withinM);
}

/** Does this way stay clear of the troops that it would fight? */
export const isClearOfTroops = (points, places) => !placesNear(points, places, ARMED_CLEARANCE_M).length;

/** Does nothing stand on it? */
export const isFreeRoad = (points, standing) => !placesNear(points, standing, ON_THE_ROAD_M).length;

/** The share of a way that runs along another. */
export const sharedShare = (milestones, points, withinM) => (
  milestones.filter((p) => distanceToPath(p, points) < withinM).length / milestones.length);

/** The nearest of these places to a point, in metres. */
export const nearestM = (point, places) => Math.min(Infinity, ...places.map((p) => distance(p, point)));
