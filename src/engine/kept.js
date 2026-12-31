/** The way of a flight whose route is its author's: nobody changes it, and the others are told of it as it is flown. */

import { distance, headingTo } from '../core/geo.js';
import { startUpMinOf, wayLengthM } from '../core/session.js';
import { tasksAt } from '../core/views.js';
import { safetyOf } from './route.js';

/** A route that passes this close to the objective goes there. */
const OVER_M = 3000;
const HOLDS = new Set(['cap', 'sead']);
/** Whoever starts like this has his engines to start, whatever the hours of his route say. */
const ENGINES_OFF = new Set(['parkingCold', 'groundCold']);

const isLanding = ({ type }) => type === 'land' || type === 'landRefuelRearm';

/** What the draw calls the point where a flight strikes: the name goes with it, wherever the next objective is. */
const STRUCK = new Set(['OBJ', 'TGT']);

/** Is the route of this flight somebody else's? */
export const isKept = ({ group, routable }) => Boolean(group) && !routable;

/** What a flight was told to go for, or what the last draw gave it, as long as that stands. @returns {object|undefined} a group */
export function toldTarget({ state, mission }, { group }) {
  const told = group.route.flatMap((_, i) => tasksAt(state, group.id, i)).map(({ params }) => params?.targetId);
  return mission.group(told.find((one) => mission.group(one)) ?? mission.last.aimOf(group));
}

/**
 * Where a flight does its part when its author sends it elsewhere than to the objective of this draw: those who are there for it go by
 * that. Null for any other.
 * @param {object} flight with its route, as `withOwnWay` gives it
 */
export function elsewhere({ fixed, part, route }) {
  if (!fixed || fixed.isOver) return null;
  const { x, y } = HOLDS.has(part) ? route.centre : route.points[route.key];
  return { x, y };
}

/**
 * @param {object} world
 * @param {object} flight one that `isKept`
 * @param {{ x: number, y: number }} objective
 * @param {object[]} circles
 * @returns {object} the flight with the `route` that it has, `key` where it does its part and `last` where it leaves it, and `fixed`, its
 *   hours: { isOver, awayM, startS, takeOffS, onStationS, untilS, endS, lateS }, `lateS` later than its route says when nobody counted the
 *   engines; the same flight when it has no route
 */
export function withOwnWay(world, flight, objective, circles) {
  const { state } = world;
  const { group: { id, route: own }, part, crew, category, type, count } = flight;
  if (own.length < 2) return flight;
  const points = own.map(({ x, y, name, speedKmh }, i) => ({ name: name || `WP${i}`, x, y, kmh: Math.max(1, speedKmh) }));
  const turns = own.findIndex((_, i) => i > 0 && tasksAt(state, id, i).some(({ task }) => task === 'orbit'));
  // it does nothing where it lands, however close that is
  const awayFrom = (place) => own.map((p, i) => (i > 0 && !(isLanding(p) && own.length > 2) ? distance(p, place) : Infinity));
  const away = awayFrom(objective);
  const nearest = (metres) => metres.indexOf(Math.min(...metres));
  /** The point where it strikes when that is not the objective: its hour there is the one that counts for those who go with it. */
  const struck = () => {
    const named = own.findIndex(({ name }, i) => i > 0 && STRUCK.has(name));
    const target = named < 0 && toldTarget(world, flight);
    return named > 0 ? named : nearest(target ? awayFrom(target) : away);
  };
  const isElsewhere = !HOLDS.has(part) && part !== 'escort' && Math.min(...away) > OVER_M;
  const key = HOLDS.has(part) && turns > 0 ? turns : isElsewhere ? struck() : nearest(away);
  const last = Math.min(key + 1, points.length - 1);
  const lengthM = wayLengthM(own);
  const [here, next] = [points[key], points[last]];
  const hours = hoursOf(own, { key, last, crew, category, type, count, tasks: tasksAt(state, id, key) });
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

function hoursOf(own, { key, last, crew, category, type, count, tasks }) {
  const [start, first] = own;
  const flyingS = distance(start, first) / 1000 / Math.max(1, first.speedKmh) * 3600;
  // whoever has an hour at his first point waits for it on the ground
  const leavesS = Math.round(first.timeLocked ? Math.max(start.etaS, first.etaS - flyingS) : start.etaS);
  const startUpS = startUpMinOf({ category, type, count }) * 60;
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
