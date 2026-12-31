/** How high the planes of a draw fly, and the pace of those that are still going up: one that is told to go fast does not climb. */

import { distance, pathLength } from '../core/geo.js';
import { CLIMB } from '../core/limits.js';

/** The planes of a team, by what they do: those who strike under those who watch. Two that do the same are this far apart. */
const PART_ALTITUDE_M = { attack: 4500, escort: 5500, sead: 6400, cap: 7600 };
const [BETWEEN_FLIGHTS_M, HEIGHTS] = [400, 3];
const CRUISE_ALTITUDE = { helicopter: { altM: 100, altRef: 'AGL' }, plane: { altM: CLIMB.usualM, altRef: 'MSL' } };

/** Those who fly together do not fly at the same height: past the third of a part, the next ones take the heights between the first. */
export function altitudeOf({ category, part, rank = 0 }) {
  const usual = CRUISE_ALTITUDE[category];
  const above = (rank % HEIGHTS) * BETWEEN_FLIGHTS_M + Math.floor(rank / HEIGHTS) * BETWEEN_FLIGHTS_M / 2;
  return category === 'plane' && PART_ALTITUDE_M[part] ? { ...usual, altM: PART_ALTITUDE_M[part] + above } : usual;
}

const startsInTheAir = (group) => group?.route[0]?.type === 'turningPoint';

/**
 * The flight with the pace of each leg on which it climbs, up to its place: slower, and its hours follow. An escort beside its flight goes
 * at the pace of that one, which has climbed already.
 */
export function withClimb(flight) {
  const { category, group, fixed, kmh, route } = flight;
  if (category !== 'plane' || fixed || !route || startsInTheAir(group)) return flight;
  const key = route.key ?? route.points.findIndex((p) => p.name === 'OBJ');
  const points = climbed(route.points, key, kmh, altitudeOf(flight).altM);
  const lostMin = points.reduce((sum, p, i) => sum + (p === route.points[i] ? 0
    : distance(points[i - 1], p) * 60 / 1000 * (1 / p.kmh - 1 / kmh)), 0);
  const { minutes, minutesToObjective } = route;
  return { ...flight, route: { ...route, points, minutes: minutes + lostMin,
    ...(minutesToObjective !== undefined && { minutesToObjective: minutesToObjective + lostMin }) } };
}

function climbed(points, key, kmh, altM) {
  const slowKmh = Math.min(kmh, Math.max(CLIMB.leastKmh, kmh * CLIMB.paceShare)), climbM = altM / CLIMB.mPerS * slowKmh / 3.6;
  return points.map((p, i) => {
    if (!i || i > key || p.kmh !== undefined) return p;
    const fromM = pathLength(points.slice(0, i)), legM = distance(points[i - 1], p);
    const slowM = Math.min(legM, climbM - fromM);
    if (slowM <= 0) return p;
    return { ...p, kmh: Math.round(legM / (slowM / slowKmh + (legM - slowM) / kmh)) };
  });
}
