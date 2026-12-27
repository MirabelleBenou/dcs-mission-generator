/** The way in and the way out: a route that keeps away from what it can, and comes back another way. */

import { distance, headingTo, offset } from '../core/geo.js';
import { angleBetween, crossingOf, distanceToPath, lengthInCircle, pathLength, samplesOf, travel } from './geometry.js';
import { SAFE_MARGIN_M, TIME_ON_TARGET_MIN } from './limits.js';
import { between } from './random.js';
import { covers } from './threats.js';

const TRIES = 240;
/** How far a leg may bow to the side, as a share of the distance: the usual, then more when nothing else will do. */
const BOW = { usual: 0.24, most: 0.5, usualTries: 150 };
const IP_NEAREST_M = { helicopter: 7000, plane: 15000 };
const IP_WANTED_M = { helicopter: 10000, plane: 25000 };
/** The initial point is this close to the axis of arrival; without one yet, anywhere on the side of the base. */
const SPREAD_DEG = { onAxis: 20, wider: 50, free: 80 };
const OTHER_WAY_DEG = 35;
/** Near the base both ways meet, and nothing can be done about it. */
const MEET_NEAR_BASE_M = 8000;
const APART_M = 3000;
const SHARED_AT_MOST = 1 / 3;
const LOOK_EVERY_M = 1000;
/** Under fire for less than this, a leg only brushes the circle. */
const BRUSH_M = 500;
const DETOURS = { most: 4, perWay: 3, stepsOut: [1.15, 1.4, 1.8] };
/** What each fault is worth, in metres of detour. */
const COST_M = {
  late: 1000000, sameWay: 400000, crossing: 300000, underFire: 80000, sharedWay: 600000, offAxisPerDeg: 3000, perMetreUnderFire: 3,
  perMetreAvoidable: 2,
};

/**
 * Take-off, one to three points, the initial point, the objective, one to three points, landing.
 *
 * @param {() => number} random
 * @param {{ base: object, objective: object, circles: { x: number, y: number, reachM: number }[], category: string,
 *           cruiseKmh: number, sessionMin: number, terrain: object, arrivalDeg?: number, dislikes?: (headingDeg: number) => number }} need
 *   arrivalDeg: from the objective, the heading that the players come from; without it, the route chooses, and `dislikes` says what coming
 *   from a heading costs
 * @returns {{ points: { name: string, x: number, y: number }[], ip: { x: number, y: number }, arrivalDeg: number, lengthM: number,
 *   minutes: number, minutesToObjective: number, underFireM: number, avoidableM: number, ipSafe: boolean, exitSafe: boolean,
 *   inTime: boolean }} underFireM: all of it; avoidableM: without the attack itself, when the objective is what is covered
 */
export function planRoute(random, need) {
  let best = null;
  for (let i = 0; i < TRIES; i++) {
    const line = drawLine(random, need, i < BOW.usualTries);
    const route = line && measure(need, line, best ? best.score : Infinity);
    if (route) best = route;
  }
  return described(need, goAround(need, best || measure(need, straightLine(need), Infinity)));
}

/** A loop: both ways bow to the right, or both to the left, so that they part and do not cross. */
function drawLine(random, { base, objective, terrain, category, arrivalDeg }, isUsual) {
  const leg = distance(base, objective);
  const farthest = Math.max(nearestIp(category, leg), leg * 0.7);
  const spread = arrivalDeg === undefined ? SPREAD_DEG.free : SPREAD_DEG[isUsual ? 'onAxis' : 'wider'];
  const axis = arrivalDeg === undefined ? headingTo(objective, base) : arrivalDeg;
  const turn = (random() < 0.5 ? 1 : -1) * leg * BOW[isUsual ? 'usual' : 'most'];
  const ip = travel(objective, axis + between(random, -spread, spread), between(random, nearestIp(category, leg), farthest));
  const there = [beside(base, ip, between(random, 0.35, 0.65), turn * random())];
  const back = [beside(objective, base, between(random, 0.2, 0.75), turn * random())];
  if ([ip, ...there, ...back].some((p) => terrain.ground(p) === 'outside')) return null;
  return category === 'helicopter' && terrain.ground(ip) === 'water' ? null : { there, ip, back };
}

const nearestIp = (category, leg) => Math.min(IP_NEAREST_M[category], leg * 0.35);

/** The edge of the map leaves no choice: the shortest way, with its points. */
const straightLine = ({ base, objective }) => ({
  there: [beside(base, objective, 0.4, 0)], ip: beside(base, objective, 0.8, 0), back: [beside(objective, base, 0.4, 0)],
});

/** A point on the way from a to b, stepped to the right. */
const beside = (a, b, share, rightM) => offset(a, headingTo(a, b), distance(a, b) * share, rightM);

/** Scores a line. The slow questions come last, and null as soon as it cannot beat the best. */
function measure(need, line, toBeat) {
  const { base, objective, circles, category, cruiseKmh, sessionMin, arrivalDeg } = need;
  const { there, ip, back } = line;
  const wayIn = [base, ...there, ip, objective];
  const wayOut = [objective, ...back, base];
  const lengthM = pathLength(wayIn) + pathLength(wayOut);
  const minutes = lengthM / 1000 / cruiseKmh * 60;
  const leg = distance(base, objective);
  const isSafe = (p) => !circles.some((c) => covers(c, p, SAFE_MARGIN_M));
  const flags = { inTime: minutes + TIME_ON_TARGET_MIN <= sessionMin, ipSafe: isSafe(ip), exitSafe: isSafe(back[0]) };
  const comesFrom = headingTo(objective, ip);
  const wantedIpM = Math.min(IP_WANTED_M[category], Math.max(nearestIp(category, leg), leg * 0.7));
  const offAxisDeg = arrivalDeg === undefined ? 0 : Math.max(0, angleBetween(comesFrom, arrivalDeg) - SPREAD_DEG.onAxis);
  let score = lengthM + Math.abs(distance(ip, objective) - wantedIpM) * 0.5 + offAxisDeg * COST_M.offAxisPerDeg
    + (angleBetween(comesFrom, headingTo(objective, back[0])) < OTHER_WAY_DEG ? COST_M.sameWay : 0)
    + (need.dislikes ? need.dislikes(comesFrom) : 0)
    + (flags.inTime ? 0 : COST_M.late) + (flags.ipSafe ? 0 : COST_M.underFire) + (flags.exitSafe ? 0 : COST_M.underFire);
  if (score >= toBeat) return null;
  const fire = fireOn(need, line);
  score += fire.underFireM * COST_M.perMetreUnderFire + fire.avoidableM * COST_M.perMetreAvoidable;
  if (score >= toBeat) return null;
  if (crossFarFromBase(base, wayIn, wayOut)) score += COST_M.crossing;
  score += Math.max(0, sharedWay(wayIn, wayOut) - SHARED_AT_MOST) * COST_M.sharedWay;
  if (score >= toBeat) return null;
  return { line, score, lengthM, minutes, minutesToObjective: pathLength(wayIn) / 1000 / cruiseKmh * 60, ...flags, ...fire };
}

/** The legs of a line; the attack is the leg to the objective and the one that leaves it. */
function legsOf({ base, objective }, { there, ip, back }) {
  const points = [base, ...there, ip, objective, ...back, base];
  const over = there.length + 2;
  return points.slice(1).map((to, i) => ({ from: points[i], to, isAttack: i + 1 === over || i === over }));
}

/** How much of the route is under fire, all told and where a detour could help, with the leg that suffers most. */
function fireOn(need, line) {
  let [underFireM, avoidableM, worst] = [0, 0, null];
  legsOf(need, line).forEach((leg, index) => {
    let [longest, avoidable] = [0, 0];
    need.circles.forEach((circle) => {
      const metres = lengthInCircle(leg.from, leg.to, circle, circle.reachM);
      longest = Math.max(longest, metres);
      if (leg.isAttack && covers(circle, need.objective)) return;
      avoidable = Math.max(avoidable, metres);
      if (metres > BRUSH_M && (!worst || metres > worst.metres)) worst = { index, metres, circle };
    });
    underFireM += longest;
    avoidableM += avoidable;
  });
  return { underFireM, avoidableM, worst };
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

function described({ base, objective }, { line: { there, ip, back }, score, worst, ...told }) {
  const points = [base, ...there, ip, objective, ...back, base];
  const names = { 0: 'BASE', [there.length + 1]: 'IP', [there.length + 2]: 'OBJ', [points.length - 1]: 'BASE' };
  return {
    points: points.map(({ x, y }, i) => ({ name: names[i] || `WP${i}`, x, y })),
    ip, arrivalDeg: headingTo(objective, ip), ...told,
  };
}
