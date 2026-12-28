/**
 * At what hour each flight of a team starts, is in its place and leaves it. They are all counted from H, when the main flights are over the
 * objective: the last ones to be ready decide it.
 */

import { distance } from '../core/geo.js';
import { SESSION } from '../core/limits.js';
import { comesInMin } from '../core/session.js';
import { SILENT_AFTER_S, entersAtS } from '../core/threats.js';

/** Shorter than this, a session leaves nobody the time to wait: the others come nearer to H. */
const SHORT_SESSION_MIN = 80;
/** Minutes on station before H, then after it. */
const STATION = {
  cap: { before: { usual: 15, short: 8 }, after: 20 },
  sead: { before: { usual: 12, short: 8 }, after: 10 },
};
/** The planes that open the way, flight after flight: nothing falls near the helicopters in the last three minutes. */
const ATTACK_BEFORE_MIN = [5, 6, 4];
/** Those who hold the sky do so until the main flights are gone, however short the session. */
const LEAST_AFTER_S = 5 * 60;
/** Those who are behind the hunters. These are on station so much before the first of them is in range, and never longer before H. */
export const COME_AFTER = new Set(['main', 'attack', 'escort']);
const MARGIN_S = 30;
const MOST_BEFORE_S = 20 * 60;
/** What a plane flies to its place, as long as nobody knows its base. */
const PLANE_WAY_MIN = 10;
const HOUR_S = 3600;

const stationOf = ({ part }, sessionMin) => {
  const { before, after } = STATION[part];
  return { before: sessionMin < SHORT_SESSION_MIN ? before.short : before.usual, after };
};

/** Minutes before H at which a flight is in its place. An escort goes by the others. */
export function beforeMin(flight, sessionMin) {
  if (flight.part === 'attack') return ATTACK_BEFORE_MIN[flight.rank % ATTACK_BEFORE_MIN.length];
  return STATION[flight.part] ? stationOf(flight, sessionMin).before : 0;
}

/** Minutes from the start of the mission until H, for one flight to be in its place by then: it has no route yet. */
export const readyMin = (flight, from, objective, sessionMin) => beforeMin(flight, sessionMin)
  + comesInMin({ startUpMin: SESSION[flight.category].startUpMin, kmh: flight.kmh }, from, objective);

/** The soonest that a team can be over its objective, from the start of the mission. */
export const soonestTogetherMin = (sessionMin) => SESSION.plane.startUpMin + PLANE_WAY_MIN + beforeMin({ part: 'cap' }, sessionMin);

/** Seconds from one place of a route to another, at the pace of the flight, or at that of those that it goes with. */
export const flyingS = ({ route: { points }, kmh }, from, to) => points.slice(from + 1, to + 1)
  .reduce((sum, p, i) => sum + distance(points[from + i], p) / 1000 / (p.kmh ?? kmh) * HOUR_S, 0);
const startUpS = ({ category }) => SESSION[category].startUpMin * 60;

/**
 * @param {object[]} flights with their routes: `key` is the point where each has its hour, `last` the one where it leaves its place;
 *   `afterS` when it comes so long after the one that it follows
 * @param {{ sessionMin: number, notBeforeS: number }} need
 * @returns {object[]} the flights, each with `hours`: { objectiveS, startS, takeOffS, onStationS, untilS, endS }, where `objectiveS` is H,
 *   and `overS` for those that go over the objective
 */
export function settleHours(flights, { sessionMin, notBeforeS }) {
  const ledOf = ({ leads }) => flights.find((f) => f.slot === leads);
  /** When a flight is in its place, once H is known; the route of its author has its own hour, and its escort goes by that. */
  const comesS = (flight, atS) => {
    if (flight.fixed) return flight.fixed.onStationS;
    const led = ledOf(flight);
    return led ? comesS(led, atS) - flyingS(led, 1, led.route.key) : usualHourS(flight, atS);
  };
  const usualHourS = (flight, atS) => atS - beforeMin(flight, sessionMin) * 60 + (flight.afterS ?? 0);
  const readyS = (f) => startUpS(f) + flyingS(f, 0, f.route.key);
  const goesByH = (f) => !f.fixed && !ledOf(f)?.fixed;
  const soonestS = Math.max(notBeforeS, ...flights.filter(goesByH).map((f) => readyS(f) - comesS(f, 0)));
  const atS = Math.max(Math.ceil(soonestS / 60) * 60, hourOfTheirsS(flights, goesByH));
  const inPlaceS = (flight) => {
    const usualS = goesByH(flight) ? comesS(flight, atS) : Math.max(readyS(flight), comesS(flight, atS));
    if (flight.part !== 'sead' || !flight.target?.reachM) return usualS;
    // a site of long range is silenced before the first of the others comes within it, as far as the hour lets the hunters be there
    const firstS = Math.min(...flights.filter((f) => COME_AFTER.has(f.part))
      .map((f) => entersAtS(wayWith(f, comesS(f, atS)), flight.target)));
    return Math.max(readyS(flight), atS - MOST_BEFORE_S, Math.min(usualS, firstS - SILENT_AFTER_S - MARGIN_S));
  };
  return flights.map((flight) => {
    const { part, route: { key, last, points }, category, crew, fixed } = flight;
    if (fixed) {
      const { isOver, awayM: _, ...own } = fixed;
      return { ...flight, ...(isOver && isOverObjective(flight) && { overS: own.onStationS }),
        hours: { objectiveS: atS, ...own, apartS: own.onStationS - usualHourS(flight, atS) } };
    }
    const onStationS = Math.round(inPlaceS(flight));
    const homeS = flyingS(flight, last, points.length - 1);
    const station = STATION[part] && stationOf(flight, sessionMin);
    // across its racetrack once more, then home
    const latestS = sessionMin * 60 - homeS - flyingS(flight, key, last);
    const wantedS = station && atS + station.after * 60;
    const untilS = Math.round(!station ? onStationS + flyingS(flight, key, last)
      : crew === 'ai' ? wantedS : Math.max(atS + LEAST_AFTER_S, Math.min(wantedS, latestS)));
    const takeOffS = Math.round(onStationS - flyingS(flight, 0, key));
    const overS = part === 'main' ? SESSION[category].overMin * 60 : 0;
    const endS = Math.round(untilS + homeS + overS + (station ? flyingS(flight, key, last) : 0));
    return {
      ...flight, ...(isOverObjective(flight) && { overS: onStationS }),
      hours: { objectiveS: atS, startS: Math.max(0, Math.floor(takeOffS - startUpS(flight))), takeOffS, onStationS, untilS, endS },
    };
  });
}

/**
 * When nobody else goes over the objective, the others are set by the flight that its author sends there, as soon as they can be; when
 * every hour is an author's, H is that of the main flight, wherever it goes.
 */
function hourOfTheirsS(flights, goesByH) {
  const main = flights.filter((f) => f.part === 'main');
  if (main.some((f) => !f.fixed)) return 0;
  const there = main.filter((f) => f.fixed.isOver);
  const others = flights.some(goesByH) ? [] : [main, flights.filter((f) => f.fixed)].find((some) => some.length);
  const set = there.length ? there : others;
  return set.length ? Math.min(...set.map((f) => f.fixed.onStationS)) : 0;
}

/** The way of a flight with the hour of each of its points, from the one at which it is in its place. */
export const wayWith = (flight, onStationS) => flight.route.points.map(({ x, y }, i) => (
  { x, y, etaS: onStationS + (i < flight.route.key ? -flyingS(flight, i, flight.route.key) : flyingS(flight, flight.route.key, i)) }));

const isOverObjective = ({ part, target }) => part === 'main' || (part === 'attack' && Boolean(target?.isObjective));
