/** How far a flight may go in a session. The generator draws by this rule and the checks judge by it: they never contradict each other. */

import { distance, pathLength } from './geo.js';
import { LOOP, SESSION } from './limits.js';

const ROUND_MIN = 5;

/**
 * @typedef {{ category: 'plane'|'helicopter', cruiseKmh: number }} Pace
 */

/**
 * What a flight really does, start to end: turns, climbs and waits included. The one speed of a drawn mission: its routes are written with
 * it, its hours are reckoned with it. @param {Pace} pace
 */
export const paceKmh = ({ category, cruiseKmh }) => Math.round(SESSION[category].kmh ?? SESSION[category].cruiseShare * cruiseKmh);
const onSiteMin = ({ category }) => SESSION[category].startUpMin + SESSION[category].overMin;

/**
 * The longest way, there and back, detours included, in metres.
 * @param {Pace} pace
 * @param {number} [waitsUntilMin] he waits for others: he is over the objective at that minute at the soonest, and still comes back in time
 */
export function longestWayM(pace, sessionMin, waitsUntilMin = 0) {
  const backMin = sessionMin - SESSION[pace.category].overMin - waitsUntilMin;
  const flyingMin = Math.max(0, Math.min(sessionMin - onSiteMin(pace), 2 * backMin));
  return Math.min(SESSION[pace.category].mostM, Math.round(flyingMin * paceKmh(pace) * 1000 / 60));
}

/** The session that a way asks for, to the next five minutes; null when no session makes it reasonable. @param {Pace} pace */
export const neededMin = (pace, lengthM) => (lengthM > SESSION[pace.category].mostM ? null
  : Math.ceil((onSiteMin(pace) + lengthM * 60 / 1000 / paceKmh(pace)) / ROUND_MIN) * ROUND_MIN);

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

/**
 * Minutes from the start of the mission until a flight is over a place that it has no route to yet.
 * @param {{ startUpMin: number, kmh: number }} who
 */
export const comesInMin = ({ startUpMin, kmh }, from, to) => startUpMin + distance(from, to) * LOOP / 1000 / kmh * 60;
