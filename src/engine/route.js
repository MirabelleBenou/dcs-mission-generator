/** The way in and the way out: a route that keeps away from what it can. */

import { distance, headingTo, offset } from '../core/geo.js';
import { angleBetween, lengthInCircle, pathLength, travel } from './geometry.js';
import { between } from './random.js';

const TRIES = 220;
const SAFE_MARGIN_M = 3000;
const TIME_ON_TARGET_MIN = 15;
const IP_NEAREST_M = { helicopter: 7000, plane: 15000 };
const IP_WANTED_M = { helicopter: 10000, plane: 25000 };
const IP_SPREAD_DEG = 80;
const SIDE_STEP = 0.24;
const OTHER_WAY_DEG = 35;
/** What each fault is worth, in metres of detour. */
const COST_M = { sameWay: 400000, late: 150000, underFire: 80000 };

/**
 * Take-off, point 1, initial point, objective, way out, landing.
 *
 * @param {() => number} random
 * @param {{ base: object, objective: object, threats: { x: number, y: number, rangeM: number }[], category: string,
 *           cruiseKmh: number, sessionMin: number, terrain: object }} need
 * @returns {{ points: { name: string, x: number, y: number }[], lengthM: number, minutes: number, underFireM: number,
 *             ipSafe: boolean, exitSafe: boolean, inTime: boolean }}
 */
export function planRoute(random, need) {
  const { base, objective, terrain, category } = need;
  const leg = distance(base, objective);
  const axis = headingTo(objective, base);
  const nearest = Math.min(IP_NEAREST_M[category], leg * 0.35);
  const farthest = Math.max(nearest, leg * 0.7);
  let best = null;
  for (let i = 0; i < TRIES; i++) {
    const ip = travel(objective, axis + between(random, -IP_SPREAD_DEG, IP_SPREAD_DEG), between(random, nearest, farthest));
    const way = beside(base, ip, between(random, 0.35, 0.65), between(random, -SIDE_STEP, SIDE_STEP) * leg);
    const exit = beside(objective, base, between(random, 0.2, 0.75), between(random, -SIDE_STEP, SIDE_STEP) * leg);
    if ([ip, way, exit].some((p) => terrain.ground(p) === 'outside')) continue;
    if (category === 'helicopter' && terrain.ground(ip) === 'water') continue;
    const route = measure(need, way, ip, exit);
    route.score += Math.abs(distance(ip, objective) - Math.min(IP_WANTED_M[category], farthest)) * 0.5;
    if (!best || route.score < best.score) best = route;
  }
  return best || straightAndBack(need);
}

/** The edge of the map leaves no choice: the shortest way, with its points. */
function straightAndBack(need) {
  const { base, objective } = need;
  return measure(need, beside(base, objective, 0.4, 0), beside(base, objective, 0.8, 0), beside(objective, base, 0.4, 0));
}

/** A point on the way from a to b, stepped to the right. */
const beside = (a, b, share, rightM) => offset(a, headingTo(a, b), distance(a, b) * share, rightM);

const costOf = (isWrong, metres) => (isWrong ? metres : 0);

function measure({ base, objective, threats, cruiseKmh, sessionMin }, way, ip, exit) {
  const line = [base, way, ip, objective, exit, base];
  const lengthM = pathLength(line);
  const minutes = lengthM / 1000 / cruiseKmh * 60;
  let underFireM = 0;
  for (let i = 1; i < line.length; i++) {
    underFireM += Math.max(0, ...threats.map((t) => lengthInCircle(line[i - 1], line[i], t, t.rangeM)));
  }
  const safe = (p) => threats.every((t) => distance(p, t) > t.rangeM + SAFE_MARGIN_M);
  const [ipSafe, exitSafe] = [safe(ip), safe(exit)];
  const inTime = minutes + TIME_ON_TARGET_MIN <= sessionMin;
  const sameWay = angleBetween(headingTo(objective, ip), headingTo(objective, exit)) < OTHER_WAY_DEG;
  const score = lengthM + underFireM * 3 + costOf(sameWay, COST_M.sameWay) + costOf(!inTime, COST_M.late)
    + costOf(!ipSafe, COST_M.underFire) + costOf(!exitSafe, COST_M.underFire);
  return {
    points: ['BASE', 'WP1', 'IP', 'OBJ', 'WP4', 'BASE'].map((name, i) => ({ name, x: line[i].x, y: line[i].y })),
    lengthM, minutes, underFireM, ipSafe, exitSafe, inTime, score,
  };
}

