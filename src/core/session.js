/** How far a flight may go in a session. The generator draws by this rule and the checks judge by it: they never contradict each other. */

import { pathLength } from './geo.js';
import { SESSION } from './limits.js';

const ROUND_MIN = 5;

/**
 * @typedef {{ category: 'plane'|'helicopter', cruiseKmh: number }} Pace
 */

/** What a flight really does, start to end: turns, climbs and waits included. */
const averageKmh = ({ category, cruiseKmh }) => SESSION[category].kmh ?? SESSION[category].cruiseShare * cruiseKmh;
const onSiteMin = ({ category }) => SESSION[category].startUpMin + SESSION[category].overMin;

/** The longest way, there and back, detours included, in metres. @param {Pace} pace */
export function longestWayM(pace, sessionMin) {
  const flyingMin = Math.max(0, sessionMin - onSiteMin(pace));
  return Math.min(SESSION[pace.category].mostM, Math.round(flyingMin * averageKmh(pace) * 1000 / 60));
}

/** The session that a way asks for, to the next five minutes; null when no session makes it reasonable. @param {Pace} pace */
export const neededMin = (pace, lengthM) => (lengthM > SESSION[pace.category].mostM ? null
  : Math.ceil((onSiteMin(pace) + lengthM * 60 / 1000 / averageKmh(pace)) / ROUND_MIN) * ROUND_MIN);

/**
 * The length of a route, counted from the middle of the airfield when it comes back there: which stand a flight gets is known last, and
 * changes nothing to what it can do.
 * @param {{ x: number, y: number, airbaseId?: number|null }[]} route
 */
export function wayLengthM(route) {
  const [start, end] = [route[0], route.at(-1)];
  const isHome = Number.isInteger(start.airbaseId) && start.airbaseId === end.airbaseId;
  return Math.round(pathLength(isHome ? [end, ...route.slice(1)] : route));
}
