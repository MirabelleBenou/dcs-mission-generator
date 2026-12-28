/** The way of a flight whose route is its author's: nobody changes it, and the others are told of it as it is flown. */

import { distance, headingTo } from '../core/geo.js';
import { SESSION } from '../core/limits.js';
import { wayLengthM } from '../core/session.js';
import { tasksAt } from '../core/views.js';
import { safetyOf } from './route.js';

/** A route that passes this close to the objective goes there. */
const OVER_M = 3000;
const HOLDS = new Set(['cap', 'sead']);
/** Whoever starts like this has his engines to start, whatever the hours of his route say. */
const ENGINES_OFF = new Set(['parkingCold', 'groundCold']);

const isLanding = ({ type }) => type === 'land' || type === 'landRefuelRearm';

/** Is the route of this flight somebody else's? */
export const isKept = ({ group, routable }) => Boolean(group) && !routable;

/**
 * @param {object} world
 * @param {object} flight one that `isKept`
 * @param {{ x: number, y: number }} objective
 * @param {object[]} circles
 * @returns {object} the flight with the `route` that it has, `key` where it does its part and `last` where it leaves it, and `fixed`, its
 *   hours: { isOver, awayM, startS, takeOffS, onStationS, untilS, endS, lateS }, `lateS` later than its route says when nobody counted the
 *   engines; the same flight when it has no route
 */
export function withOwnWay({ state }, flight, objective, circles) {
  const { group: { id, route: own }, part, crew, category } = flight;
  if (own.length < 2) return flight;
  const points = own.map(({ x, y, name, speedKmh }, i) => ({ name: name || `WP${i}`, x, y, kmh: Math.max(1, speedKmh) }));
  const turns = own.findIndex((_, i) => i > 0 && tasksAt(state, id, i).some(({ task }) => task === 'orbit'));
  // it does nothing where it lands, however close that is
  const away = own.map((p, i) => (i > 0 && !(isLanding(p) && own.length > 2) ? distance(p, objective) : Infinity));
  const key = HOLDS.has(part) && turns > 0 ? turns : away.indexOf(Math.min(...away));
  const last = Math.min(key + 1, points.length - 1);
  const lengthM = wayLengthM(own);
  const [here, next] = [points[key], points[last]];
  const hours = hoursOf(own, { key, last, crew, category, tasks: tasksAt(state, id, key) });
  return {
    ...flight, fixed: { isOver: away[key] <= OVER_M, awayM: Math.min(...away), ...hours },
    route: {
      points, key, last, lengthM, minutes: Math.round((own.at(-1).etaS - own[0].etaS) / 60), minutesToObjective: 0,
      ip: points[key - 1], arrivalDeg: headingTo(here, points[key - 1]), centre: { x: (here.x + next.x) / 2, y: (here.y + next.y) / 2 },
      // what is wrong with it is for the checks of the mission to say: no other draw would change it
      underFireM: safetyOf({ points, key }, circles).underFireM, avoidableM: 0, ipSafe: true, exitSafe: true,
    },
  };
}

function hoursOf(own, { key, last, crew, category, tasks }) {
  const [start, first] = own;
  const flyingS = distance(start, first) / 1000 / Math.max(1, first.speedKmh) * 3600;
  // whoever has an hour at his first point waits for it on the ground
  const leavesS = Math.round(first.timeLocked ? Math.max(start.etaS, first.etaS - flyingS) : start.etaS);
  const startUpS = SESSION[category].startUpMin * 60;
  const lateS = crew === 'players' && ENGINES_OFF.has(start.type) ? Math.max(0, Math.round(start.etaS) + startUpS - leavesS) : 0;
  const takeOffS = leavesS + lateS;
  const startS = crew === 'ai' ? Math.min(takeOffS, start.etaS) : Math.max(start.etaS, takeOffS - startUpS);
  const onStationS = Math.max(takeOffS, Math.round(own[key].etaS) + lateS);
  // straight home from there, it has left as soon as it is over it
  const leaves = isLanding(own[last]) ? own[key] : own[last];
  const until = tasks.find(({ task }) => task === 'orbit')?.until?.atS ?? leaves.etaS + lateS;
  const untilS = Math.max(onStationS, Math.round(until));
  return { startS: Math.floor(startS), takeOffS, onStationS, untilS, endS: Math.max(untilS, Math.round(own.at(-1).etaS) + lateS), lateS };
}
