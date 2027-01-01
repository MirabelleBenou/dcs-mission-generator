/** How far a flight may go in a session. The generator draws by this rule and the checks judge by it: they never contradict each other. */

import { distance, pathLength } from './geo.js';
import { CLIMB, HELICOPTER_START, LARGE_FIELD_M, LOOP, SESSION } from './limits.js';
import { longestRunwayM } from './runways.js';

const ROUND_MIN = 5;

/**
 * @typedef {{ category: 'plane'|'helicopter', cruiseKmh: number, type?: string, count?: number }} Pace
 */

/**
 * What a flight really does, start to end: turns, climbs and waits included. The one speed of a drawn mission: its routes are written with
 * it, its hours are reckoned with it. @param {Pace} pace
 */
export const paceKmh = ({ category, cruiseKmh }) => Math.round(SESSION[category].kmh ?? SESSION[category].cruiseShare * cruiseKmh);

/**
 * Minutes from a cold start to the wheels of the last aircraft of a flight in the air; those of one or two usual helicopters, or of planes,
 * when nobody knows who flies. How far one goes in a session is reckoned without the place, which is only known later.
 * @param {{ category: 'plane'|'helicopter', type?: string, count?: number }} who
 * @param {{ isDeck?: boolean, runways?: { lengthM: number }[] }|null} [place] the airfield or the ship that they leave from
 */
export function startUpMinOf({ category, type, count = 1 }, place = null) {
  const { startUpMin } = SESSION[category], { typesMin, asOne, perMoreMin, largeFieldMin, shipMin } = HELICOPTER_START;
  if (category === 'plane') return startUpMin;
  if (place?.isDeck) return typesMin[type] ?? shipMin;
  const usualMin = (typesMin[type] ?? startUpMin) + Math.max(0, count - asOne) * perMoreMin;
  return place?.runways && longestRunwayM(place) >= LARGE_FIELD_M ? Math.max(usualMin, largeFieldMin) : usualMin;
}

/** What a plane loses on the way while it climbs. */
const climbMin = ({ category }) => (category === 'plane' ? CLIMB.usualM / CLIMB.mPerS / 60 * (1 - CLIMB.paceShare) : 0);
/**
 * The pace of a leg on which a plane still climbs, `fromM` after its take-off, to a height that it has not reached; null once it is there.
 * @param {number} kmh its pace once it is up @param {{ altM: number, legM: number, fromM?: number }} leg
 */
export function climbingKmh(kmh, { altM, legM, fromM = 0 }) {
  const slowKmh = Math.min(kmh, Math.max(CLIMB.leastKmh, kmh * CLIMB.paceShare)),
    slowM = Math.min(legM, altM / CLIMB.mPerS * slowKmh / 3.6 - fromM);
  return slowM <= 0 ? null : Math.round(legM / (slowM / slowKmh + (legM - slowM) / kmh));
}

const onSiteMin = (pace) => startUpMinOf(pace) + SESSION[pace.category].overMin + climbMin(pace);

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
export const wayLengthM = (route) => Math.round(pathLength(fromMiddle(endsAtShip(route) ? route.slice(0, -1) : route)));

/** The point where a ship will be when its flight is back: the landing after it is written where the ship starts, and nobody goes there. */
export const SHIP_POINT = 'SHIP';
const endsAtShip = (route) => route.at(-2)?.name === SHIP_POINT && Number.isInteger(route.at(-1).padUnitId);

/** The route from the middle of its airfield, when it comes back there. */
export function fromMiddle(route) {
  const [start, end] = [route[0], route.at(-1)];
  return Number.isInteger(start.airbaseId) && start.airbaseId === end.airbaseId ? [end, ...route.slice(1)] : route;
}

/**
 * With its engines running, a flight is in the air so soon, and from the runway sooner still. Seen in DCS at the end of 2026 from a parking
 * place: helicopters in 41 to 78 s, F-14A in 176 to 209, F/A-18C in 130 to 219. Neither open ground nor a runway has been seen.
 */
const HOT_START_MIN = { helicopter: { parkingHot: 1, groundHot: 1, runway: 1 }, plane: { parkingHot: 3, groundHot: 3, runway: 1 } };
/** Those minutes, or undefined for a flight that starts cold, or in the air. @param {string} [type] that of its first point */
export const hotStartMinOf = ({ category }, type) => HOT_START_MIN[category][type];

/** How much longer than its leg an aircraft may take before one says that it waits: roundings, and the turns that DCS counts. */
const WAITS_FROM = 1.05;
/** On a leg of an hour or more, engines that start are less than that share of it; no turn takes so long. */
const NO_TURN_S = 45;
/** Does a flight that has its hour wait before a leg? @param {number} tookS from hour to hour @param {number} fliesS at its speed */
export const isWait = (tookS, fliesS) => tookS > fliesS * WAITS_FROM || tookS > fliesS + NO_TURN_S;
const AIR_START = 'turningPoint';

/**
 * How long a route takes, in minutes: the one reckoning of it, so that a screen says the same before and after somebody has touched the
 * flight. `flownMin`: every leg at its own speed; what is waited is apart. `groundMin`: from the hour of the start to the wheels up, the
 * engines included; `airMin`: on a racetrack. Nobody waits before a leg that has no fixed hour, and the speed of one that has only an hour
 * is what DCS makes of it: then the next speed says better how fast he flies. One that is faster than its hour asks for waits, and its
 * speed is his own: that of a plane that climbs, slower than what follows.
 * @param {import('./views.js').PointView[]} route
 * @returns {{ flownMin: number, groundMin: number, airMin: number }}
 */
export function timesOf(route) {
  const speedAt = (i) => {
    const { speedKmh, timeLocked, speedLocked, etaS } = route[i], own = Math.max(1, speedKmh);
    const isOfItsHour = timeLocked && !speedLocked
      && !isWait(etaS - route[i - 1].etaS, distance(route[i - 1], route[i]) * 3.6 / own);
    return isOfItsHour ? Math.max(own, route[i + 1]?.speedKmh ?? 0) : own;
  };
  const points = fromMiddle(route), waits = { groundMin: 0, airMin: 0 };
  let flownS = 0;
  points.slice(1).forEach((to, i) => {
    const secondsPerM = 3.6 / speedAt(i + 1), took = to.etaS - route[i].etaS, flies = distance(route[i], to) * secondsPerM;
    flownS += distance(points[i], to) * secondsPerM;
    if (to.timeLocked && isWait(took, flies)) waits[i || route[0].type === AIR_START ? 'airMin' : 'groundMin'] += (took - flies) / 60;
  });
  return { flownMin: Math.round(flownS / 60), groundMin: Math.round(waits.groundMin), airMin: Math.round(waits.airMin) };
}

/**
 * Minutes from the start of the mission until a flight is over a place that it has no route to yet.
 * @param {{ startUpMin: number, kmh: number, category: 'plane'|'helicopter' }} who
 */
export const comesInMin = ({ startUpMin, kmh, category }, from, to) => startUpMin + climbMin({ category })
  + distance(from, to) * LOOP / 1000 / kmh * 60;
