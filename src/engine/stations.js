/** Where a flight that does not strike has its place: a racetrack in the sky, or the side of those that it escorts. */

import { distance, headingTo, lengthInCircle, offset, pathLength } from '../core/geo.js';
import { angleBetween, travel } from './geometry.js';
import { SAFE_MARGIN_M } from '../core/limits.js';
import { between } from './random.js';

const TRIES = 160;
const PLACES_TO_COMPARE = 12;
/** One point on a way of transit, this share of it to the side, when the straight line goes through a range. */
const ASIDE = [0, 0.12, -0.12, 0.25, -0.25, 0.4, -0.4, 0.6, -0.6];
const PER_METRE_UNDER_FIRE = 6;
/** Between the enemy and the objective, across the way that his fighters would come. Two flights do not keep the same sky: `apartM`. */
const CAP = {
  plane: { awayM: [20000, 40000], spreadDeg: 60, lateAwayM: [15000, 70000], lateSpreadDeg: 180, legM: [30000, 50000], apartM: 25000 },
  // with missiles against aircraft, one stays close to the others
  helicopter: { awayM: [5000, 12000], spreadDeg: 180, lateAwayM: [5000, 30000], lateSpreadDeg: 180, legM: [8000, 12000], apartM: 6000 },
};
/** Beyond the reach of what it hunts, and within that of its missiles. */
const SEAD = { beyondM: [6000, 14000], leastM: 12000, withoutTargetM: [22000, 32000], spreadDeg: 95, legM: [20000, 28000], offAxisDeg: 45 };
/** An escort flies beside the others: helicopters keep in sight of one another. */
const BESIDE_M = { plane: 4000, helicopter: 800 };

/**
 * @typedef {object} StationNeed
 * @property {object} base { x, y }
 * @property {{ x: number, y: number, reachM: number }[]} circles every range that a flight keeps out of
 * @property {object} terrain
 * @property {number} kmh
 * @property {'plane'|'helicopter'} category
 */

/**
 * The racetrack of those who keep the sky: on the side of the enemy, out of every range. Where that side has no free sky, any other.
 * @param {StationNeed & { objective: object, enemyDeg: number, others: object[] }} need enemyDeg: from the objective, the heading of the
 *   enemy; others: the middles of the racetracks of the same sort
 */
export function planCap(random, need) {
  const { objective, enemyDeg, others, category } = need;
  const usual = CAP[category];
  return bestTrack(need, (isLate) => {
    const [awayM, spreadDeg] = isLate ? [usual.lateAwayM, usual.lateSpreadDeg] : [usual.awayM, usual.spreadDeg];
    const centre = travel(objective, enemyDeg + between(random, -spreadDeg, spreadDeg), between(random, ...awayM));
    if (!isLate && others.some((other) => distance(other, centre) < usual.apartM)) return null;
    return { centre, acrossDeg: headingTo(objective, centre) + 90, legM: between(random, ...usual.legM) };
  });
}

/**
 * The racetrack of those who hunt radars, from a side of their own: neither that of the helicopters, nor that of the attack.
 * @param {StationNeed & { target: { x: number, y: number, reachM: number }, axesDeg: number[], hasTarget: boolean }} need
 */
export function planSead(random, need) {
  const { base, target, axesDeg, hasTarget } = need;
  const home = headingTo(target, base);
  return bestTrack(need, (isLate) => {
    const heading = home + between(random, -SEAD.spreadDeg, SEAD.spreadDeg) * (isLate ? 1.8 : 1);
    if (!isLate && axesDeg.some((deg) => angleBetween(heading, deg) < SEAD.offAxisDeg)) return null;
    const metres = hasTarget ? Math.max(SEAD.leastM, target.reachM) + between(random, ...SEAD.beyondM)
      : between(random, ...SEAD.withoutTargetM);
    return { centre: travel(target, heading, metres), acrossDeg: heading + 90, legM: between(random, ...SEAD.legM) };
  });
}

/** The best of a few racetracks that nothing reaches: the nearest to the base. @returns {object|null} a route, with `key` and `last` */
function bestTrack(need, drawTrack) {
  let best = null;
  let seen = 0;
  for (let i = 0; i < TRIES && seen < PLACES_TO_COMPARE; i++) {
    const track = drawTrack(i > TRIES / 2);
    const ends = track && [0, 180].map((side) => travel(track.centre, track.acrossDeg + side, track.legM / 2));
    if (!ends || !isFree(need, ends)) continue;
    seen++;
    const isInOrder = distance(ends[0], need.base) < distance(ends[1], need.base);
    const route = routeBy(need, isInOrder ? ends : [ends[1], ends[0]]);
    if (!best || route.score < best.score) best = { ...route, centre: track.centre };
  }
  return best;
}

/** On the map, and out of every range from one end to the other. */
const isFree = ({ circles, terrain }, [a, b]) => [a, b].every((p) => terrain.ground(p) !== 'outside')
  && circles.every((c) => !lengthInCircle(a, b, c, c.reachM + SAFE_MARGIN_M));

/**
 * The way of an escort: with the others from their first point to the one after the objective, at their side. What they attack is theirs:
 * none of its points bears the name of an attack.
 * @param {StationNeed} need
 * @param {{ route: { points: object[], last: number }, kmh: number }} led those that it goes with; `last`: where they leave the objective
 */
export function planEscort(need, { route: { points, last }, kmh }) {
  const along = points.slice(1, last + 1);
  const ways = [1, -1].map((side) => side * BESIDE_M[need.category]).map((right) => routeBy(need, along.map((p, i) => {
    const [a, b] = i ? [along[i - 1], p] : [p, along[1]];
    return offset(p, headingTo(a, b), 0, right);
  })));
  const best = ways.reduce((a, b) => (b.score < a.score ? b : a));
  const isBeside = (i) => i > best.key && i <= best.last;
  return { ...best, points: best.points.map((p, i) => (isBeside(i) ? { ...p, kmh } : p)) };
}

/** Back and forth on the first half of the way to a place, for those who have no free sky any closer. */
export function planHalfway(need, place) {
  const [a, centre, b] = [0.3, 0.4, 0.5].map((share) => (
    { x: need.base.x + (place.x - need.base.x) * share, y: need.base.y + (place.y - need.base.y) * share }));
  return { ...routeBy(need, [a, b]), centre };
}

/** From the base to these places and back, round what can be gone round. `key`, `last`: the first and the last of them in the route. */
function routeBy(need, stops) {
  const { base, circles, kmh } = need;
  const [there, back] = [transit(need, base, stops[0]), transit(need, stops.at(-1), base)];
  const places = [base, ...there, ...stops, ...back, base];
  const underFireM = places.slice(1).reduce((sum, p, i) => sum + Math.max(0, ...circles.map((c) => (
    lengthInCircle(places[i], p, c, c.reachM)))), 0);
  const lengthM = pathLength(places);
  const key = there.length + 1;
  return {
    points: places.map(({ x, y }, i) => ({ name: i && i < places.length - 1 ? `WP${i}` : 'BASE', x, y })),
    key, last: key + stops.length - 1,
    lengthM, minutes: lengthM / 1000 / kmh * 60, underFireM, avoidableM: underFireM, ipSafe: true, exitSafe: true,
    score: lengthM + underFireM * PER_METRE_UNDER_FIRE,
  };
}

/** The points between two places: none when the straight line will do. */
function transit({ circles, terrain }, from, to) {
  const metres = distance(from, to);
  const costOf = (way) => {
    const stops = [from, ...way, to];
    const fireM = stops.slice(1).reduce((sum, p, i) => sum
      + circles.reduce((all, c) => all + lengthInCircle(stops[i], p, c, c.reachM), 0), 0);
    return pathLength(stops) + fireM * PER_METRE_UNDER_FIRE;
  };
  return ASIDE.map((share) => (share ? [offset(from, headingTo(from, to), metres / 2, share * metres)] : []))
    .filter((way) => way.every((p) => terrain.ground(p) !== 'outside'))
    .map((way) => ({ way, cost: costOf(way) })).reduce((a, b) => (b.cost < a.cost ? b : a)).way;
}
