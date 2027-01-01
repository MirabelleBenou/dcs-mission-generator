/** What happens and when, once the hour of the players is known: where the column starts, when the fight begins, who flies over first. */

import { distance } from '../core/geo.js';
import { apartM, contactOf, signalOf, withAdvance } from './contact.js';
import { driveOf } from './drive.js';
import { GENRES } from './genres.js';
import { metOnTheWay } from './given.js';
import { readyMin, settleHours, waitForOwnHours } from './hours.js';
import { ROUND_ABOUT_MIN, SESSION } from '../core/limits.js';
import { startUpMinOf } from '../core/session.js';
import { startMarch } from './march.js';
import { firstShotAtM } from './strength.js';
import { wakesBeforeS } from './waiting.js';

/** The others come once the hunters have done their work, and before the smoke is gone. */
const AFTER_HUNTERS_S = 6 * 60;
/** Later than this, what is on its way has gone too far. */
const LATE_S = 90;
const LOOK_EVERY_S = 20;
/** Nobody waits longer than this on the ground for a column that he could meet before. */
const SOONER_S = 3 * 60;

/**
 * @typedef {object} Story every hour is in seconds from the start of the mission
 * @property {{ x: number, y: number, atS: number }} [meeting] where and when the players find what they look for, when that is not at once
 * @property {object} [contact] see `contactOf`
 * @property {{ x: number, y: number, atS: number }} [end] what the column must not reach
 * @property {{ x: number, y: number }} [start] where the force that moves is when the mission starts
 * @property {{ on: 'friends'|'enemy', colour: string }} [signal] smoke on demand
 */

/**
 * @param {object} scene with its approach
 * @param {number} [arrivalS] the hour of the players over the objective, when their routes are known
 * @returns {object|null} the scene with everything at its hour, and `story`; null when the column finds no clear stretch to start from
 */
export function settleStory(world, scene, arrivalS = expectedS(world, scene)) {
  const settled = (SETTLE[world.order.genre] || (() => ({ objective: scene.objective, story: {} })))(world, scene, arrivalS);
  return settled && { ...scene, ...settled };
}

/**
 * The way that is flown may be much longer than the one we reckoned with, once the enemy is placed. What is on its way then starts further
 * back or goes slower, so that nobody comes after the battle. What the user placed keeps its hour, and two forces that wait for the players
 * go by theirs.
 */
export function waitForFlights(world, scene, flights) {
  const { objective: { given, advance, isThere }, story: { contact } } = scene;
  if (isFree(contact) && flights.length) return settleStory(world, scene, firstOver(flights));
  if (!isLate(scene, flights) || (given && (!advance || isThere))) return scene;
  return settleStory(world, scene, firstOver(flights)) ?? scene;
}

/** Does the hour of the flights say nothing to this fight, and the other way round? It waits for them, or it begins with the mission. */
const isFree = (contact) => Boolean(contact?.waits || contact?.atOnce);

/** The hour of the players over the objective: that of the first ones, or H when they work together. */
export const firstOver = (flights) => Math.min(...flights.map((f) => f.hours?.objectiveS ?? f.overS));
const isLate = ({ story: { meeting } }, flights) => Boolean(meeting) && flights.length > 0 && firstOver(flights) >= meeting.atS + LATE_S;

/**
 * A column of the user does not wait: when the way that is flown is longer than the one we reckoned with, the players meet it further on.
 * @returns {object|null} the scene at that place, whose routes are to be drawn again; null when they are in time
 */
export function meetFurther(world, scene, flights) {
  const { objective, story } = scene;
  if (!objective.given || !objective.march || !isLate(scene, flights)) return null;
  return metAt(world, scene, firstOver(flights));
}

/** The same scene with the column of the user met at another hour, and so at another place. */
function metAt({ terrain, tables }, { objective, story, ...scene }, atS) {
  const drive = driveOf(terrain, objective.group, tables), met = metOnTheWay(objective, drive, { ...drive.at(atS), atS });
  return { ...scene, objective: met, story: { ...story, ...met.march } };
}

/**
 * The hour of the meeting was reckoned before anybody had his way: when the players take a shorter one, they meet the column of the user as
 * soon as they can, which leaves them the time to stop it.
 * @param {number} leastS the hour that was wanted first
 * @returns {object|null} the scene at that place, whose routes are to be drawn again; null when they would hardly win anything
 */
export function meetSooner(world, scene, flights, leastS) {
  const { objective, story } = scene;
  if (!objective.given || !objective.march || !flights.length) return null;
  const readyS = firstOver(timeFlights(world, { ...scene, story: { ...story, meeting: undefined } }, flights));
  const atS = Math.max(leastS, Math.round(readyS));
  return story.meeting.atS - atS >= SOONER_S ? metAt(world, scene, atS) : null;
}

/** When the last flight is there, by the way that it would take today; a team waits for each of its own to be in his place. */
export function expectedS(world, scene) {
  const leaveMin = Math.max(...[scene.base, ...scene.flights.map((f) => f.base)].map(world.players.leavingFrom));
  const inPlaceMin = scene.others.map((f) => readyMin(f, f.base, scene.objective, world.order.sessionMin));
  return Math.round(Math.max(leaveMin + ROUND_ABOUT_MIN + minutesToMeet(world, scene), ...inPlaceMin) * 60);
}

/** The time to the objective of the last one there: a flight that found no room on the base of the others comes from further. */
function minutesToMeet({ players }, { approach, base, objective, flights }) {
  const straight = (from, kmh) => distance(from, objective) / kmh;
  const longest = Math.max(...flights.map((f) => straight(f.base, f.kmh)), straight(base, players.kmh));
  return approach.minutesToObjective * longest / straight(base, players.kmh);
}

/** The place of the first vehicle. */
const startOf = ({ group, units }) => {
  const { x, y } = group ?? units[0];
  return { x, y };
};

/**
 * How long two forces drive before the first shot, wherever each comes from: 0 when they start in range, their whole way at the latest.
 * @param {number} rangeM how far apart they are then
 */
function fightS({ terrain, tables }, rangeM, ...forces) {
  const both = forces.map((force) => {
    // one that was there starts from where it stands, and one that we place from its first vehicle
    const { units, route = [] } = force.group ?? force;
    const [first] = units;
    const drive = driveOf(terrain, force.group ?? { route: [first, ...route], followsRoads: false, units }, tables);
    return { units, first, drive, endS: drive ? drive.end.atS : 0 };
  });
  const placesAt = (atS) => both.map(({ units, first, drive }) => {
    const { x, y } = drive ? drive.at(atS) : first;
    return units.map((u) => ({ x: u.x + x - first.x, y: u.y + y - first.y }));
  });
  const lastS = Math.max(...both.map(({ endS }) => endS));
  for (let atS = 0; atS < lastS; atS += LOOK_EVERY_S) if (apartM(...placesAt(atS)) < rangeM) return atS;
  return Math.round(lastS);
}

const SETTLE = {
  support(world, { objective }, arrivalS) {
    const { x, y, advance, isThere, hasOwnHour } = objective;
    const timed = advance && !isThere ? withAdvance(objective) : objective;
    const [ours, theirs] = [timed.friends, timed].map((force) => (force.group ?? force).units);
    const [comes, stands] = advance?.by === 'friends' ? [ours, theirs] : [theirs, ours];
    const drivesS = fightS(world, firstShotAtM(stands, comes, world.tables), timed, timed.friends);
    const { fight } = world.order;
    const contact = hasOwnHour ? contactOf(objective, drivesS)
      : fight?.starts === 'atOnce' ? { ...contactOf(objective, drivesS), atOnce: true }
        : contactOf(objective, arrivalS - wakesBeforeS(drivesS, fight) + drivesS, { drivesS });
    // those who wait for the players are met whenever these come; a force that has its hour is met as it opens fire, at the soonest
    const meeting = { x, y, atS: hasOwnHour ? Math.max(arrivalS, contact.atS) : arrivalS };
    const start = advance && startOf(advance.by === 'friends' ? timed.friends : timed);
    return { objective: timed, story: { meeting, contact, start, signal: signalOf(contact) } };
  },
  // the place and the men wait: only the hour by which they have to be there is to be set, once the ways are known
  transport: (_, { objective }) => ({ objective, story: {} }),
  interdiction(world, { objective, base }, arrivalS) {
    const started = objective.way ? startMarch(world, objective, arrivalS, base) : objective;
    return started && { objective: started, story: { ...started.march, start: startOf(started) } };
  },
};

/**
 * Gives each flight its hour over the objective: together, or the radar hunters first, for the genres that keep hours; for a strike, the
 * one at which it is there. A team keeps hours whatever the genre, each flight its own.
 * @returns {object[]} the flights, with `overS`, and the `hours` of a team
 */
export function timeFlights(world, { story }, flights) {
  const { genre, sessionMin } = world.order;
  const meetingS = story.meeting && !isFree(story.contact) ? story.meeting.atS : 0;
  if (world.players.isTeam) return settleHours(flights, { sessionMin, notBeforeS: meetingS });
  const naturalS = (flight) => Math.round((flight.opensS ?? 0)
    + (startUpMinOf(flight, flight.base?.airfield) + flight.route.minutesToObjective) * 60);
  // nobody waits for the others: each has the hour at which he is there
  if (!GENRES[genre].keepsHours) return flights.map((f) => ({ ...f, overS: naturalS(f) }));
  const hunters = flights.filter((f) => f.role === 'sead');
  const isFirst = (f) => !hunters.length || hunters.includes(f);
  const homeS = ({ overS, category, route, lift }) => overS
    + (route.minutes - route.minutesToObjective + (lift ? 0 : SESSION[category].overMin)) * 60;
  return waitForOwnHours(flights, (isCounted, isAlone) => {
    const meetsS = isAlone ? 0 : meetingS;
    const firstS = Math.max(meetsS, ...flights.filter((f) => isFirst(f) && isCounted(f)).map(naturalS));
    return { atS: firstS, flights: flights.map((f) => {
      const wantedS = isFirst(f) ? firstS : firstS + AFTER_HUNTERS_S;
      return { ...f, overS: Math.max(naturalS(f), wantedS), ...(!isCounted(f) && naturalS(f) > wantedS && { isBehind: true }) };
    }) };
  }, homeS, sessionMin);
}
