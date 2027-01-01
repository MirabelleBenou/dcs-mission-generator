/**
 * At what hour each flight of a team starts, is in its place and leaves it. They are all counted from H, when those who go over the
 * objective together are there: the last ones to be ready decide it.
 */

import { distance } from '../core/geo.js';
import { LOOP, SESSION } from '../core/limits.js';
import { comesInMin, hotStartMinOf, startUpMinOf } from '../core/session.js';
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
/** Those who hold the sky do so until those over the objective are gone, however short the session. */
const LEAST_AFTER_S = 5 * 60;
/** Those who serve a flight that is there before H are in their place so much before it all the same. */
const LEAST_BEFORE_S = 5 * 60;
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
export const readyMin = (flight, from, objective, sessionMin) => beforeMin(flight, sessionMin) + (flight.opensS ?? 0) / 60
  + comesInMin({ startUpMin: startUpMinOf(flight, from.airfield), kmh: flight.kmh, category: flight.category }, from, objective);

/** The soonest that a team can be over its objective, from the start of the mission. */
export const soonestTogetherMin = (sessionMin) => SESSION.plane.startUpMin + PLANE_WAY_MIN + beforeMin({ part: 'cap' }, sessionMin);

/** Seconds from one place of a route to another, at the pace of the flight or of those that it goes with; and what it waits there. */
export const flyingS = ({ route: { points }, kmh }, from, to) => points.slice(from + 1, to + 1)
  .reduce((sum, p, i) => sum + (points[from + i].waitS ?? 0) + distance(points[from + i], p) / 1000 / (p.kmh ?? kmh) * HOUR_S, 0);
const startUpS = (flight) => (
  (flight.crew === 'ai' && hotStartMinOf(flight, flight.group?.route[0]?.type)) || startUpMinOf(flight, flight.base?.airfield)) * 60;
/** A way there and back that hardly parts is this much longer than the straight line. */
const LEAST_LOOP = 1.07;
/** Home so much after the end of the session is still in time. */
const LATE_HOME_MIN = 1;
/**
 * The same for flights that go together: what a large airfield adds to the engines of one of them was not known when the session was shared
 * out, and puts them all back by as much.
 */
export const lateHomeS = (flights) => LATE_HOME_MIN * 60
  + Math.max(0, ...flights.map((f) => startUpMinOf(f, f.base?.airfield) - startUpMinOf(f))) * 60;

/**
 * An hour that somebody gave to a flight, `opensS`, is his: the others wait for it, as for the slowest of them. When the session does not
 * hold it, they go without waiting, and that flight keeps its hour, with none at its points. One of a team that is in its place in time
 * keeps those of the team: when they bring it home late, it is the session that is too short for all of them.
 * @param {object[]} flights
 * @param {(isCounted: (flight: object) => boolean, isAlone?: boolean) => { flights: object[], atS: number }} settle the hours, set by those
 *   that count; alone, a flight meets what is on its way when it can: the hour of the meeting was put back for the others
 * @param {(flight: object) => number} homeS when a flight that has its hours is back
 * @param {number} sessionMin
 * @returns {object[]} the flights with their hours; `isUnlocked`: no hour at its points; `isHomeInTime`: it is, were it alone
 */
export function waitForOwnHours(flights, settle, homeS, sessionMin) {
  const all = settle(() => true);
  const latestS = sessionMin * 60 + lateHomeS(flights), isLate = (f) => homeS(f) > latestS;
  // a route that is its author's has his hours already
  const isOwn = (f) => Boolean(f.opensS) && !f.fixed;
  if (!flights.some(isOwn) || !all.flights.some((f) => !f.fixed && isLate(f) && (f.crew !== 'ai' || isOwn(f)))) return all.flights;
  const others = flights.some((f) => !isOwn(f)) ? settle((f) => !isOwn(f)) : all;
  const isHomeInTime = ({ slot }) => !isLate(settle((f) => f.slot === slot, true).flights.find((f) => f.slot === slot));
  const isLeft = (f) => isOwn(f) && (f.isBehind || (!f.hours && isLate(f)));
  return (others.atS < all.atS ? others : all).flights
    .map((f) => (isLeft(f) ? { ...f, isUnlocked: true, isHomeInTime: isHomeInTime(f) } : f));
}

/**
 * @param {object[]} flights with their routes: `key` is the point where each has its hour, `last` the one where it leaves its place;
 *   `afterS` when it comes so long after the one that it follows
 * @param {{ sessionMin: number, notBeforeS: number }} need
 * @returns {object[]} the flights, each with `hours`: { objectiveS, startS, takeOffS, onStationS, untilS, endS }, where `objectiveS` is H,
 *   and `overS` for those that go over the objective
 */
export function settleHours(flights, need) {
  const main = flights.filter((f) => f.part === 'main' && !f.fixed);
  // the others are there for those who go over the objective: when somebody chose the hour of all of these, he chose that of everybody
  if (main.length && main.every((f) => f.opensS)) return hoursBy(flights, need, () => true);
  return waitForOwnHours(flights, (isCounted, isAlone) => {
    const settled = hoursBy(flights, isAlone ? { ...need, notBeforeS: 0 } : need, isCounted);
    return { flights: settled, atS: settled[0]?.hours.objectiveS ?? 0 };
  }, ({ hours }) => hours.endS, need.sessionMin);
}

/**
 * How far a main flight may really go, there and back: it is only known once everybody has his way and H is set. Before, it was reckoned
 * from the longest wait there may be, and may have left no room for a way back that is another one. The way in fills the wait, the way
 * back the rest of the session. H may also come later than was reckoned: those whom that brings home late have less room, when it is
 * enough.
 * @returns {object[]} the flights, those that were short of room, or have too much, with the `longestM` that they have
 */
export function withRealRoom(flights, sessionMin) {
  return flights.map((flight) => {
    const { part, category, fixed, hours, isUnlocked, kmh, longestM, opensS = 0, route: { points } } = flight;
    // who carries men has his trips counted already
    if (part !== 'main' || fixed || !hours || flight.lift) return flight;
    const straightM = 2 * distance(points[0], points[flight.route.key]), atMin = hours.onStationS / 60;
    const eachMin = Math.min(atMin - (opensS + startUpS(flight)) / 60, sessionMin - SESSION[category].overMin - atMin);
    const realM = Math.min(SESSION[category].mostM, 2 * eachMin * kmh * 1000 / 60);
    // H came later than was reckoned, and a way with detours brings them home late: one with less of them does not
    const isLate = hours.endS > sessionMin * 60 && !isUnlocked;
    if (isLate && realM >= straightM * LEAST_LOOP) return { ...flight, longestM: Math.min(longestM, realM) };
    return longestM >= LOOP * straightM ? flight : { ...flight, longestM: Math.max(longestM, realM) };
  });
}

/** H is set by the flights that count; one that does not may be behind its hour, `isBehind`. */
function hoursBy(flights, { sessionMin, notBeforeS }, isCounted) {
  const ledOf = ({ leads }) => flights.find((f) => f.slot === leads);
  const servedBy = ({ serves }) => flights.find((f) => f.slot === serves);
  /** When a flight is in its place, once H is known; the route of its author has its own hour, and its escort goes by that. */
  const comesS = (flight, atS) => {
    if (flight.fixed) return flight.fixed.onStationS;
    const led = ledOf(flight);
    if (!led) return usualHourS(flight, atS);
    // an escort goes by those that it goes with, however late they are
    const theirsS = led.fixed || isCounted(led) ? comesS(led, atS) : Math.max(readyS(led), comesS(led, atS));
    return theirsS - flyingS(led, 1, led.route.key);
  };
  const usualHourS = (flight, atS) => {
    const usualS = (hourS) => hourS - beforeMin(flight, sessionMin) * 60 + (flight.afterS ?? 0);
    const served = STATION[flight.part] && servedBy(flight);
    if (!served) return usualS(atS);
    // one that has an hour of its own keeps those who are there for it; the others serve everybody by serving one
    return hasOwnHour(served) ? usualS(servedS(served, atS)) : Math.min(usualS(atS), servedS(served, atS) - LEAST_BEFORE_S);
  };
  const hasOwnHour = (f) => Boolean(f.fixed) || !isCounted(f);
  const servedS = (served, atS) => (served.fixed || isCounted(served) ? comesS(served, atS)
    : Math.max(readyS(served), comesS(served, atS)));
  /** The hour that the end of a station is counted from: H, or that of the flight that it serves when it comes later. */
  const heldFromS = (flight, atS) => {
    const served = servedBy(flight);
    return !served ? atS : hasOwnHour(served) ? servedS(served, atS) : Math.max(atS, servedS(served, atS));
  };
  const readyS = (f) => (f.opensS ?? 0) + startUpS(f) + flyingS(f, 0, f.route.key);
  const goesByH = (f) => !f.fixed && !ledOf(f)?.fixed && !(servedBy(f) && hasOwnHour(servedBy(f)));
  const theirsS = hourOfTheirsS(flights, goesByH);
  /**
   * Nobody moves the hour of an author: one that waits on station is there a little later than usual rather than have all the others come
   * later than those that they are there for.
   */
  const waitsLess = (f) => {
    if (!theirsS || !STATION[f.part] || !goesByH(f)) return false;
    const served = servedBy(f), latestS = theirsS - STATION[f.part].before.short * 60;
    return readyS(f) <= (served ? Math.min(latestS, servedS(served, theirsS) - LEAST_BEFORE_S) : latestS);
  };
  const setsH = (f) => goesByH(f) && isCounted(f) && !waitsLess(f);
  const soonestS = Math.max(notBeforeS, ...flights.filter(setsH).map((f) => readyS(f) - comesS(f, 0)));
  const atS = Math.max(Math.ceil(soonestS / 60) * 60, theirsS);
  const inPlaceS = (flight) => {
    const usualS = goesByH(flight) && !waitsLess(flight) ? comesS(flight, atS) : Math.max(readyS(flight), comesS(flight, atS));
    // hunters may have gone sooner: who holds the sky over them does so too, as far as it can
    const served = flight.part === 'cap' && servedBy(flight);
    if (served?.part === 'sead') return Math.min(usualS, Math.max(readyS(flight), inPlaceS(served) - LEAST_BEFORE_S));
    if (flight.part !== 'sead' || !flight.target?.reachM) return usualS;
    // a site of long range is silenced before the first of the others comes within it, as far as the hour lets the hunters be there
    const firstS = Math.min(...flights.filter((f) => COME_AFTER.has(f.part))
      .map((f) => entersAtS(wayWith(f, comesS(f, atS)), flight.target)));
    const soonS = Math.max(readyS(flight), atS - MOST_BEFORE_S, Math.min(usualS, firstS - SILENT_AFTER_S - MARGIN_S));
    // one that is ready after its usual hour is late, and that is said: its place is no later for that
    return Math.min(soonS, usualS);
  };
  return flights.map((flight) => {
    const { part, route: { key, last, points }, category, crew, fixed, opensS = 0 } = flight;
    if (fixed) {
      const { isOver, awayM: _, ...own } = fixed;
      return { ...flight, ...(isOver && isOverObjective(flight) && { overS: own.onStationS }),
        hours: { objectiveS: atS, ...own, apartS: own.onStationS - usualHourS(flight, atS) } };
    }
    const placeS = inPlaceS(flight);
    const isBehind = !isCounted(flight) && readyS(flight) > placeS + 1;
    // the AI leaves as soon as it starts: on its racetrack, it is there the sooner
    const isEarly = crew === 'ai' && opensS > 0 && Boolean(STATION[part]);
    const onStationS = Math.round(isBehind || isEarly ? readyS(flight) : placeS);
    const homeS = flyingS(flight, last, points.length - 1);
    const station = STATION[part] && stationOf(flight, sessionMin);
    // across its racetrack once more, then home
    const latestS = sessionMin * 60 - homeS - flyingS(flight, key, last);
    const heldS = heldFromS(flight, atS), wantedS = station && heldS + station.after * 60;
    const untilS = Math.round(!station ? onStationS + flyingS(flight, key, last)
      : Math.max(onStationS, crew === 'ai' ? wantedS : Math.max(heldS + LEAST_AFTER_S, Math.min(wantedS, latestS))));
    // as the route has it: the hour of its first point is a whole second, and the leg to it comes before
    const firstS = Math.round(onStationS - flyingS(flight, 1, key));
    const takeOffS = crew === 'ai' && opensS > 0 ? opensS + startUpS(flight) : Math.round(firstS - flyingS(flight, 0, 1));
    const overS = part === 'main' && !flight.lift ? SESSION[category].overMin * 60 : 0;
    const endS = Math.round(untilS + homeS + overS + (station ? flyingS(flight, key, last) : 0));
    return {
      ...flight, ...(isOverObjective(flight) && { overS: onStationS }), ...(isBehind && { isBehind }),
      hours: { objectiveS: atS, startS: Math.max(opensS, Math.floor(takeOffS - startUpS(flight))), takeOffS, onStationS, untilS, endS },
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
  // nobody has found a place: there is no hour to go by either
  const others = flights.some(goesByH) ? [] : [main, flights.filter((f) => f.fixed)].find((some) => some.length) ?? [];
  const set = there.length ? there : others;
  return set.length ? Math.min(...set.map((f) => f.fixed.onStationS)) : 0;
}

/** The way of a flight with the hour of each of its points, from the one at which it is in its place. */
export const wayWith = (flight, onStationS) => flight.route.points.map(({ x, y }, i) => (
  { x, y, etaS: onStationS + (i < flight.route.key ? -flyingS(flight, i, flight.route.key) : flyingS(flight, flight.route.key, i)) }));

const isOverObjective = ({ part, target }) => part === 'main' || (part === 'attack' && Boolean(target?.isObjective));
