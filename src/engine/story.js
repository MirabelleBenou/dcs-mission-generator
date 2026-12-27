/** What happens and when, once the hour of the players is known: where the column starts, when the fight begins, who flies over first. */

import { distance } from '../core/geo.js';
import { contactOf, signalOf, timeAdvance } from './contact.js';
import { GENRES } from './genres.js';
import { CONTACT_LEAD_MIN, SESSION } from '../core/limits.js';
import { followRoute, startMarch } from './march.js';

/** The way that is flown goes round what the enemy placed since, and nobody starts his engines in ten minutes sharp. */
const ROUND_ABOUT_MIN = 4;
/** The others come once the hunters have done their work, and before the smoke is gone. */
const AFTER_HUNTERS_S = 6 * 60;
/** Later than this, what is on its way has gone too far. */
const LATE_S = 90;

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
 * back or goes slower, so that nobody comes after the battle. What the user placed keeps its hour.
 */
export function waitForFlights(world, scene, flights) {
  const { story: { meeting }, objective } = scene;
  const firstS = Math.min(...flights.map((f) => f.overS));
  if (!meeting || objective.given || !flights.length || firstS < meeting.atS + LATE_S) return scene;
  return settleStory(world, scene, firstS) ?? scene;
}

const expectedS = (world, scene) => Math.round((world.players.startUpMin + ROUND_ABOUT_MIN + minutesToMeet(world, scene)) * 60);

/** The time to the objective of the last one there: a flight that found no room on the base of the others comes from further. */
function minutesToMeet({ players }, { approach, base, objective, flights }) {
  const straight = (from, cruiseKmh) => distance(from, objective) / cruiseKmh;
  const longest = Math.max(...flights.map((f) => straight(f.base, f.cruiseKmh)), straight(base, players.cruiseKmh));
  return approach.minutesToObjective * longest / straight(base, players.cruiseKmh);
}

/** The place of the first vehicle. */
const startOf = ({ group, units }) => {
  const { x, y } = group ?? units[0];
  return { x, y };
};

const SETTLE = {
  support({ terrain }, { objective }, arrivalS) {
    const { x, y, group, advance, isThere } = objective;
    const endOf = (g) => followRoute(terrain, g, arrivalS)?.end.atS ?? 0;
    const timed = advance && !isThere ? timeAdvance(objective, arrivalS)
      : { objective, atS: Math.max(endOf(group), isThere ? endOf(objective.friends.group) : 0) };
    const contact = contactOf(objective, Math.round(timed.atS));
    const meeting = { x, y, atS: Math.max(arrivalS, contact.atS + CONTACT_LEAD_MIN * 60) };
    const { friends } = timed.objective;
    const start = advance && startOf(advance.by === 'friends' ? friends : timed.objective);
    return { objective: timed.objective, story: { meeting, contact, start, signal: signalOf(contact) } };
  },
  interdiction(world, { objective, base }, arrivalS) {
    const started = objective.way ? startMarch(world, objective, arrivalS, base) : objective;
    return started && { objective: started, story: { ...started.march, start: startOf(started) } };
  },
};

/**
 * Gives each flight its hour over the objective, for the genres that keep hours: together, or the radar hunters first.
 * @returns {object[]} the flights, with `overS` when they have one
 */
export function timeFlights(world, { story }, flights) {
  const { genre } = world.order;
  if (!GENRES[genre].keepsHours) return flights;
  const naturalS = ({ category, route }) => Math.round((SESSION[category].startUpMin + route.minutesToObjective) * 60);
  const hunters = flights.filter((f) => f.role === 'sead');
  const isFirst = (f) => !hunters.length || hunters.includes(f);
  const firstS = Math.max(story.meeting ? story.meeting.atS : 0, ...flights.filter(isFirst).map(naturalS));
  return flights.map((f) => ({ ...f, overS: isFirst(f) ? firstS : Math.max(naturalS(f), firstS + AFTER_HUNTERS_S) }));
}
