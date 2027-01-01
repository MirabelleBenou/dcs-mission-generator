/** The way in and the way out: a route that keeps away from what it can, and comes back another way. */

import { distance, headingTo, offset, pathLength } from '../core/geo.js';
import { angleBetween, crossingOf, distanceToPath, samplesOf, travel } from './geometry.js';
import { SAFE_MARGIN_M } from '../core/limits.js';
import { between } from './random.js';
import { covers, underFire } from '../core/threats.js';

const TRIES = { usual: 240, most: 1000 };
/** How far a leg may bow to the side, as a share of the distance: the usual, then more when nothing else will do. */
const BOW = { usual: 0.24, most: 0.5, usualTries: 150 };
const IP_NEAREST_M = { helicopter: 7000, plane: 15000 };
const IP_WANTED_M = { helicopter: 10000, plane: 25000 };
/** The initial point is this close to the axis of arrival; without one yet, anywhere on the side of the base. */
const SPREAD_DEG = { onAxis: 20, wider: 50, free: 80, ofWidest: 1.6 };
const OTHER_WAY_DEG = 35;
const LEAVES_BY_DEG = 170;
const LEAVES_M = [12000, 26000];
/** Near the base both ways meet, and nothing can be done about it. */
const MEET_NEAR_BASE_M = 8000;
const APART_M = 3000;
const SHARED_AT_MOST = 1 / 3;
/** With more of it beside the way in, and a base this far, one sees a single way where there is room for two: the search goes on. */
const ALIKE = { share: 0.4, fromM: 20000 };
const LOOK_EVERY_M = 1000;
const DETOURS = { most: 4, perWay: 3, stepsOut: [1.15, 1.4, 1.8] };
/** What each fault is worth, in metres of detour. */
const COST_M = {
  late: 10000000, sameWay: 400000, crossing: 300000, underFire: 80000, sharedWay: 600000, offAxisPerDeg: 3000, perMetreUnderFire: 3,
  perMetreAvoidable: 2, closeToOthers: 60000, perMetreTooDeep: 4, atSea: 150000,
};

/**
 * Take-off, one to three points, the initial point, the objective, one to three points, landing.
 *
 * @param {() => number} random
 * @param {{ base: object, objective: object, circles: { x: number, y: number, reachM: number }[], category: string,
 *           kmh: number, longestM: number, terrain: object, arrivalDeg?: number, dislikes?: (headingDeg: number) => number,
 *           closeTo?: (wayIn: object[], wayOut: object[]) => number }} need
 *   longestM: what the session allows, detours included; it is only passed when the straight line there and back is longer
 *   arrivalDeg: from the objective, the heading that the players come from; without it, the route chooses, and `dislikes` says what coming
 *   from a heading costs; closeTo: how often this way passes over others, who are to be kept away from;
 *   home: where the way ends, when that is not where it began: a ship has gone on, or the men were taken somewhere else than at the base;
 *   isFromShip: whoever leaves from one comes over the sea, and may have his initial point there when the land has no room for it;
 *   tooDeepM: how much too far behind the front line a place is, where there is one
 * @returns {{ points: { name: string, x: number, y: number }[], ip: { x: number, y: number }, arrivalDeg: number, lengthM: number,
 *   minutes: number, minutesToObjective: number, underFireM: number, avoidableM: number, ipSafe: boolean, exitSafe: boolean,
 *   inTime: boolean }} underFireM: all of it; avoidableM: without the attack itself, when the objective is what is covered
 */
export function planRoute(random, need) {
  // whatever the detours cost, there is always this one
  let best = measure(need, straightLine(need), Infinity);
  const isAlike = () => best.shared > ALIKE.share && distance(need.base, need.objective) > ALIKE.fromM;
  const search = (isOverWater) => {
    for (let i = 0; i < TRIES.usual || (i < TRIES.most && isAlike()); i++) {
      const line = drawLine(random, need, { isUsual: i < BOW.usualTries, isOverWater });
      const route = line && measure(need, line, best ? best.score : Infinity);
      if (route) best = route;
    }
  };
  search(false);
  // around an island, or a harbour attacked from the sea, a helicopter has no ground to come over, or only on the wrong side
  if (need.category === 'helicopter' && best.inTime && best.isOneWay) search(true);
  return described(need, goAround(need, best));
}

/** A loop: both ways bow to the right, or both to the left, so that they part and do not cross; the less time is left, the narrower. */
function drawLine(random, asked, { isUsual, isOverWater }) {
  const { base, objective, home, isFromShip, terrain, category, arrivalDeg, longestM, closeTo } = asked;
  const leg = distance(base, objective);
  // the widest that a way of this length may bow, as a share of the distance: a triangle on each side of the straight line
  const widest = Math.sqrt(Math.max(0, (longestM / 2 / leg) ** 2 - 1)) / 2;
  const farthest = Math.max(nearestIp(category, leg), leg * 0.7);
  const spread = Math.min(arrivalDeg === undefined ? SPREAD_DEG.free : SPREAD_DEG[isUsual ? 'onAxis' : 'wider'],
    Math.atan(2 * widest) * 180 / Math.PI * SPREAD_DEG.ofWidest);
  const axis = arrivalDeg === undefined ? headingTo(objective, base) : arrivalDeg;
  const turn = (random() < 0.5 ? 1 : -1) * leg * Math.min(widest, BOW[isUsual ? 'usual' : 'most']);
  const ip = travel(objective, axis + between(random, -spread, spread), between(random, nearestIp(category, leg), farthest));
  const there = [beside(base, ip, between(random, 0.35, 0.65), turn * random())];
  // who keeps away from others may leave by any side
  const back = [closeTo ? travel(objective, axis + between(random, -LEAVES_BY_DEG, LEAVES_BY_DEG), between(random, ...LEAVES_M))
    : beside(objective, home ?? base, between(random, 0.2, 0.75), turn * random())];
  if ([ip, ...there, ...back].some((p) => terrain.ground(p) === 'outside')) return null;
  return category === 'helicopter' && !isFromShip && !isOverWater && terrain.ground(ip) === 'water' ? null : { there, ip, back };
}

const nearestIp = (category, leg) => Math.min(IP_NEAREST_M[category], leg * 0.35);

/** The edge of the map leaves no choice: the shortest way, with its points. */
const straightLine = ({ base, objective, home = base }) => ({
  there: [beside(base, objective, 0.4, 0)], ip: beside(base, objective, 0.8, 0), back: [beside(objective, home, 0.4, 0)],
});

/** A point on the way from a to b, stepped to the right. */
const beside = (a, b, share, rightM) => offset(a, headingTo(a, b), distance(a, b) * share, rightM);

/** Scores a line. The slow questions come last, and null as soon as it cannot beat the best. */
function measure(need, line, toBeat) {
  const { base, objective, home = base, circles, category, kmh, longestM, arrivalDeg } = need;
  const { there, ip, back } = line;
  const wayIn = [base, ...there, ip, objective];
  const wayOut = [objective, ...back, home];
  const lengthM = pathLength(wayIn) + pathLength(wayOut);
  const minutes = lengthM / 1000 / kmh * 60;
  const leg = distance(base, objective);
  const isSafe = (p) => !circles.some((c) => covers(c, p, SAFE_MARGIN_M));
  const flags = { inTime: lengthM <= longestM, ipSafe: isSafe(ip), exitSafe: isSafe(back[0]) };
  const comesFrom = headingTo(objective, ip);
  const wantedIpM = Math.min(IP_WANTED_M[category], Math.max(nearestIp(category, leg), leg * 0.7));
  const isSameWay = angleBetween(comesFrom, headingTo(objective, back[0])) < OTHER_WAY_DEG;
  const offAxisDeg = arrivalDeg === undefined ? 0 : Math.max(0, angleBetween(comesFrom, arrivalDeg) - SPREAD_DEG.onAxis);
  let score = lengthM + Math.abs(distance(ip, objective) - wantedIpM) * 0.5 + offAxisDeg * COST_M.offAxisPerDeg
    + (isSameWay ? COST_M.sameWay : 0)
    + (need.dislikes ? need.dislikes(comesFrom) : 0) + (need.isFromShip && need.terrain.ground(ip) === 'water' ? COST_M.atSea : 0)
    + (flags.inTime ? 0 : COST_M.late) + (flags.ipSafe ? 0 : COST_M.underFire) + (flags.exitSafe ? 0 : COST_M.underFire);
  if (score >= toBeat) return null;
  const fire = underFire(legsOf(need, line), circles, objective);
  score += fire.underFireM * COST_M.perMetreUnderFire + fire.avoidableM * COST_M.perMetreAvoidable;
  if (score >= toBeat) return null;
  if (need.tooDeepM) score += Math.max(...[...there, ip, ...back].map(need.tooDeepM)) * COST_M.perMetreTooDeep;
  if (score >= toBeat) return null;
  const isCrossed = crossFarFromBase(base, wayIn, wayOut);
  if (isCrossed) score += COST_M.crossing;
  // the landing on a ship is written where it is at the start: that last leg is on the map too
  const shared = sharedWay(wayIn, need.isFromShip ? [...wayOut, base] : wayOut);
  score += Math.max(0, shared - SHARED_AT_MOST) * COST_M.sharedWay;
  if (need.closeTo && score < toBeat) score += need.closeTo(wayIn, wayOut) * COST_M.closeToOthers;
  if (score >= toBeat) return null;
  return { line, score, shared, isOneWay: isSameWay || isCrossed, lengthM, minutes,
    minutesToObjective: pathLength(wayIn) / 1000 / kmh * 60, ...flags, ...fire };
}

/** The legs of a line; the attack is the leg to the objective and the one that leaves it. */
function legsOf({ base, objective, home = base }, { there, ip, back }) {
  const points = [base, ...there, ip, objective, ...back, home];
  const over = there.length + 2;
  return points.slice(1).map((to, i) => ({ from: points[i], to, isAttack: i + 1 === over || i === over }));
}

/**
 * What a way that is drawn meets among these circles, as `planRoute` tells it of its own: `key` is its point over what it goes for.
 * @returns {{ ipSafe: boolean, exitSafe: boolean, underFireM: number, avoidableM: number }}
 */
export function safetyOf({ points, key }, circles) {
  const legs = points.slice(1).map((to, i) => ({ from: points[i], to, isAttack: i + 1 === key || i === key }));
  const isSafe = (p) => !circles.some((c) => covers(c, p, SAFE_MARGIN_M));
  const { underFireM, avoidableM } = underFire(legs, circles, points[key]);
  return { ipSafe: isSafe(points[key - 1]), exitSafe: isSafe(points[key + 1] ?? points[key]), underFireM, avoidableM };
}

function crossFarFromBase(base, wayIn, wayOut) {
  for (let i = 1; i < wayIn.length; i++) {
    for (let j = 1; j < wayOut.length; j++) {
      const at = crossingOf([wayIn[i - 1], wayIn[i]], [wayOut[j - 1], wayOut[j]]);
      if (at && distance(at, base) > MEET_NEAR_BASE_M) return true;
    }
  }
  return false;
}

/** The share of the way out that runs beside the way in. */
function sharedWay(wayIn, wayOut) {
  const samples = samplesOf(wayOut, LOOK_EVERY_M);
  return samples.filter((p) => distanceToPath(p, wayIn) < APART_M).length / samples.length;
}

/** Adds a point beside the circle that a leg cuts, as long as the route gets better for it. */
function goAround(need, route) {
  let best = route;
  for (let i = 0; i < DETOURS.most && best.worst; i++) {
    const { index, circle } = best.worst;
    const { from, to } = legsOf(need, best.line)[index];
    const heading = headingTo(from, to);
    let better = null;
    DETOURS.stepsOut.forEach((step) => [90, -90].forEach((side) => {
      const point = travel(circle, heading + side, circle.reachM * step);
      const line = need.terrain.ground(point) === 'outside' ? null : withPoint(best.line, index, point);
      better = (line && measure(need, line, (better || best).score)) || better;
    }));
    if (!better) break;
    best = better;
  }
  return best;
}

/** The line with one more point on a leg; null on the attack, or when that way has enough of them. */
function withPoint({ there, ip, back }, legIndex, point) {
  const afterObjective = legIndex - there.length - 2;
  if (legIndex <= there.length && there.length < DETOURS.perWay) return { there: there.toSpliced(legIndex, 0, point), ip, back };
  return afterObjective >= 0 && back.length < DETOURS.perWay ? { there, ip, back: back.toSpliced(afterObjective, 0, point) } : null;
}

function described({ base, objective, home = base }, { line: { there, ip, back }, score, shared, worst, ...told }) {
  const points = [base, ...there, ip, objective, ...back, home];
  const names = { 0: 'BASE', [there.length + 1]: 'IP', [there.length + 2]: 'OBJ', [points.length - 1]: 'BASE' };
  return {
    points: points.map(({ x, y }, i) => ({ name: names[i] || `WP${i}`, x, y })),
    ip, arrivalDeg: headingTo(objective, ip), ...told,
  };
}
